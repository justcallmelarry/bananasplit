package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

const (
	maxBodyBytes    = 1 << 20
	maxMessages     = 500
	maxPayloadBytes = 3072
	concurrency     = 10
	ttlSeconds      = 24 * 60 * 60
	sendTimeout     = 10 * time.Second
	maxDelaySeconds = 60
	// maxWaiting caps the messages held for a delayed send, so a flood of them cannot grow memory.
	maxWaiting = 1000
)

// Config is everything the handler needs. Client and AllowPrivateEndpoints exist for tests, which
// aim the helper at a local stub push service.
type Config struct {
	Secret                string
	Subject               string
	PublicKey             string
	PrivateKey            string
	Client                *http.Client
	AllowPrivateEndpoints bool
	// After runs f once d has passed; time.AfterFunc unless a test replaces it.
	After func(d time.Duration, f func())
}

type message struct {
	Subscription struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
	} `json:"subscription"`
	Payload json.RawMessage `json:"payload"`
}

type result struct {
	Status string `json:"status"`
}

type sender struct {
	cfg     Config
	client  *http.Client
	mu      sync.Mutex
	waiting int
}

// NewHandler is the sender. POST /send takes {"messages": [{subscription, payload}]} and answers
// {"results": [{"status"}]} in the same order, status being "ok", "gone" (the push service says
// 404 or 410: the subscription no longer exists) or "failed". With "delay" (1 to 60 seconds) it
// answers 202 {"queued": n} at once and sends later, reporting nothing; a restart in between
// loses the messages. Stateless: nothing is stored.
func NewHandler(cfg Config) http.Handler {
	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: sendTimeout}
	}
	if cfg.After == nil {
		cfg.After = func(d time.Duration, f func()) { time.AfterFunc(d, f) }
	}
	s := &sender{cfg: cfg, client: client}
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.HandleFunc("/send", s.send)
	return mux
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		log.Printf("writing the response: %v", err)
	}
}

func fail(w http.ResponseWriter, status int, text string) {
	reply(w, status, map[string]string{"error": text})
}

func (s *sender) secretMatches(given string) bool {
	a, b := sha256.Sum256([]byte(given)), sha256.Sum256([]byte(s.cfg.Secret))
	return subtle.ConstantTimeCompare(a[:], b[:]) == 1
}

func (s *sender) send(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		fail(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	if !s.secretMatches(r.Header.Get("x-push-secret")) {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var body struct {
		Messages []message `json:"messages"`
		Delay    int       `json:"delay"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&body); err != nil {
		fail(w, http.StatusBadRequest, "body is not JSON")
		return
	}
	if len(body.Messages) == 0 || len(body.Messages) > maxMessages {
		fail(w, http.StatusBadRequest, "messages must hold 1 to 500 entries")
		return
	}
	if body.Delay < 0 || body.Delay > maxDelaySeconds {
		fail(w, http.StatusBadRequest, "delay must be 0 to 60 seconds")
		return
	}
	if body.Delay == 0 {
		reply(w, http.StatusOK, map[string][]result{"results": s.deliverAll(body.Messages)})
		return
	}

	count := len(body.Messages)
	s.mu.Lock()
	full := s.waiting+count > maxWaiting
	if !full {
		s.waiting += count
	}
	s.mu.Unlock()
	if full {
		fail(w, http.StatusServiceUnavailable, "too many delayed messages waiting")
		return
	}
	s.cfg.After(time.Duration(body.Delay)*time.Second, func() {
		s.deliverAll(body.Messages)
		s.mu.Lock()
		s.waiting -= count
		s.mu.Unlock()
	})
	reply(w, http.StatusAccepted, map[string]int{"queued": count})
}

func (s *sender) deliverAll(messages []message) []result {
	results := make([]result, len(messages))
	slots := make(chan struct{}, concurrency)
	var wg sync.WaitGroup
	for i, m := range messages {
		slots <- struct{}{}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-slots }()
			results[i] = s.deliver(m)
		}()
	}
	wg.Wait()
	return results
}

// publicHTTPS is true for an https address with a real host name: a push service is never an
// address inside the helper's own network.
func publicHTTPS(endpoint string) bool {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" {
		return false
	}
	host := u.Hostname()
	return strings.Contains(host, ".") && net.ParseIP(host) == nil
}

func (s *sender) deliver(m message) result {
	sub := m.Subscription
	if sub.Endpoint == "" || sub.Keys.P256dh == "" || sub.Keys.Auth == "" || len(m.Payload) == 0 {
		return result{"failed"}
	}
	if !s.cfg.AllowPrivateEndpoints && !publicHTTPS(sub.Endpoint) {
		return result{"failed"}
	}
	payload := []byte(m.Payload)
	var text string
	if json.Unmarshal(m.Payload, &text) == nil {
		payload = []byte(text)
	}
	if len(payload) > maxPayloadBytes {
		return result{"failed"}
	}

	// The library adds "mailto:" to anything that does not start with "https:".
	response, err := webpush.SendNotification(payload, &webpush.Subscription{
		Endpoint: sub.Endpoint,
		Keys:     webpush.Keys{P256dh: sub.Keys.P256dh, Auth: sub.Keys.Auth},
	}, &webpush.Options{
		HTTPClient:      s.client,
		Subscriber:      strings.TrimPrefix(s.cfg.Subject, "mailto:"),
		VAPIDPublicKey:  s.cfg.PublicKey,
		VAPIDPrivateKey: s.cfg.PrivateKey,
		TTL:             ttlSeconds,
	})
	if err != nil {
		return result{"failed"}
	}
	defer response.Body.Close()
	switch {
	case response.StatusCode >= 200 && response.StatusCode < 300:
		return result{"ok"}
	case response.StatusCode == http.StatusNotFound || response.StatusCode == http.StatusGone:
		return result{"gone"}
	}
	return result{"failed"}
}

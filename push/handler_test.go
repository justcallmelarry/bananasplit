package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

const secret = "a-shared-secret"

var b64 = base64.RawURLEncoding

type received struct {
	url     string
	headers http.Header
	body    []byte
}

// stub is a push service: it records what it is sent and answers with `status`.
type stub struct {
	*httptest.Server
	mu       sync.Mutex
	status   int
	requests []received
}

func newStub(t *testing.T) *stub {
	t.Helper()
	s := &stub{status: http.StatusCreated}
	s.Server = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		s.mu.Lock()
		defer s.mu.Unlock()
		s.requests = append(s.requests, received{r.URL.Path, r.Header.Clone(), body})
		w.WriteHeader(s.status)
	}))
	t.Cleanup(s.Close)
	return s
}

func (s *stub) setStatus(status int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status = status
}

func (s *stub) last(t *testing.T) received {
	t.Helper()
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.requests) == 0 {
		t.Fatal("the push service got nothing")
	}
	return s.requests[len(s.requests)-1]
}

func (s *stub) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.requests)
}

type keys struct {
	private *ecdh.PrivateKey
	auth    []byte
}

func newKeys(t *testing.T) keys {
	t.Helper()
	private, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	auth := make([]byte, 16)
	if _, err := rand.Read(auth); err != nil {
		t.Fatal(err)
	}
	return keys{private, auth}
}

func (k keys) json() map[string]string {
	return map[string]string{"p256dh": b64.EncodeToString(k.private.PublicKey().Bytes()), "auth": b64.EncodeToString(k.auth)}
}

// decrypt does what a browser does with a push message body (RFC 8291, RFC 8188 aes128gcm).
func (k keys) decrypt(t *testing.T, body []byte) string {
	t.Helper()
	salt, idLength := body[:16], int(body[20])
	senderKey, ciphertext := body[21:21+idLength], body[21+idLength:]
	sender, err := ecdh.P256().NewPublicKey(senderKey)
	if err != nil {
		t.Fatal(err)
	}
	shared, err := k.private.ECDH(sender)
	if err != nil {
		t.Fatal(err)
	}
	info := append(append([]byte("WebPush: info\x00"), k.private.PublicKey().Bytes()...), senderKey...)
	ikm, _ := hkdf.Key(sha256.New, shared, k.auth, string(info), 32)
	key, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	padded, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		t.Fatalf("the payload does not decrypt: %v", err)
	}
	return string(padded[:bytes.LastIndexByte(padded, 0x02)])
}

type fixture struct {
	handler http.Handler
	push    *stub
	public  string
}

func newFixture(t *testing.T) fixture {
	t.Helper()
	return newFixtureWith(t, nil)
}

func newFixtureWith(t *testing.T, after func(time.Duration, func())) fixture {
	t.Helper()
	push := newStub(t)
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}
	handler := NewHandler(Config{
		Secret:                secret,
		Subject:               "mailto:ops@example.com",
		PublicKey:             public,
		PrivateKey:            private,
		Client:                push.Client(),
		AllowPrivateEndpoints: true,
		After:                 after,
	})
	return fixture{handler, push, public}
}

func (f fixture) post(t *testing.T, body any, given string) (int, map[string]json.RawMessage) {
	t.Helper()
	raw, ok := body.(string)
	if !ok {
		encoded, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		raw = string(encoded)
	}
	request := httptest.NewRequest(http.MethodPost, "/send", strings.NewReader(raw))
	if given != "" {
		request.Header.Set("x-push-secret", given)
	}
	response := httptest.NewRecorder()
	f.handler.ServeHTTP(response, request)
	var out map[string]json.RawMessage
	_ = json.Unmarshal(response.Body.Bytes(), &out)
	return response.Code, out
}

func (f fixture) statuses(t *testing.T, messages []map[string]any) []string {
	t.Helper()
	code, out := f.post(t, map[string]any{"messages": messages}, secret)
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, out["error"])
	}
	var results []result
	if err := json.Unmarshal(out["results"], &results); err != nil {
		t.Fatal(err)
	}
	statuses := make([]string, len(results))
	for i, r := range results {
		statuses[i] = r.Status
	}
	return statuses
}

func (f fixture) message(path string, k keys, payload any) map[string]any {
	return map[string]any{
		"subscription": map[string]any{"endpoint": f.push.URL + path, "keys": k.json()},
		"payload":      payload,
	}
}

func equal(t *testing.T, got, want []string) {
	t.Helper()
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestRefusesAMissingOrWrongSecret(t *testing.T) {
	f := newFixture(t)
	message := f.message("/a", newKeys(t), map[string]string{})
	for _, given := range []string{"", "wrong"} {
		code, _ := f.post(t, map[string]any{"messages": []any{message}}, given)
		if code != http.StatusUnauthorized {
			t.Errorf("secret %q: status %d, want 401", given, code)
		}
	}
	if f.push.count() != 0 {
		t.Error("something was sent")
	}
}

func TestEncryptsForTheSubscriptionAndSignsWithTheVAPIDKey(t *testing.T) {
	f := newFixture(t)
	device := newKeys(t)
	payload := map[string]string{"title": "Trip", "body": "Alice added Pizza, €24.00 (you owe €12.00)"}

	equal(t, f.statuses(t, []map[string]any{f.message("/one", device, payload)}), []string{"ok"})

	request := f.push.last(t)
	if request.url != "/one" {
		t.Errorf("url %q", request.url)
	}
	if got := request.headers.Get("Content-Encoding"); got != "aes128gcm" {
		t.Errorf("content-encoding %q", got)
	}
	if request.headers.Get("TTL") != "86400" {
		t.Errorf("ttl %q", request.headers.Get("TTL"))
	}
	var got map[string]string
	if err := json.Unmarshal([]byte(device.decrypt(t, request.body)), &got); err != nil {
		t.Fatal(err)
	}
	if got["title"] != payload["title"] || got["body"] != payload["body"] {
		t.Errorf("payload %v", got)
	}

	scheme, rest, _ := strings.Cut(request.headers.Get("Authorization"), " ")
	if scheme != "vapid" || !strings.HasSuffix(rest, ", k="+f.public) {
		t.Fatalf("authorization %q", request.headers.Get("Authorization"))
	}
	token := strings.TrimPrefix(strings.SplitN(rest, ",", 2)[0], "t=")
	parts := strings.Split(token, ".")
	claims, _ := b64.DecodeString(parts[1])
	var parsed map[string]any
	if err := json.Unmarshal(claims, &parsed); err != nil {
		t.Fatal(err)
	}
	if parsed["sub"] != "mailto:ops@example.com" || parsed["aud"] != f.push.URL {
		t.Errorf("claims %v", parsed)
	}
	assertSigned(t, f.public, parts)
}

func assertSigned(t *testing.T, public string, parts []string) {
	t.Helper()
	raw, _ := b64.DecodeString(public)
	key, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), raw)
	if err != nil {
		t.Fatal(err)
	}
	signature, _ := b64.DecodeString(parts[2])
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	r, s := new(big.Int).SetBytes(signature[:32]), new(big.Int).SetBytes(signature[32:])
	if !ecdsa.Verify(key, digest[:], r, s) {
		t.Error("the VAPID token is not signed by the VAPID key")
	}
}

func TestSendsTextPayloadsAsIs(t *testing.T) {
	f := newFixture(t)
	device := newKeys(t)
	equal(t, f.statuses(t, []map[string]any{f.message("/text", device, "plain text")}), []string{"ok"})
	if got := device.decrypt(t, f.push.last(t).body); got != "plain text" {
		t.Errorf("payload %q", got)
	}
}

func TestReportsWhatThePushServiceSaid(t *testing.T) {
	f := newFixture(t)
	for status, want := range map[int]string{201: "ok", 200: "ok", 404: "gone", 410: "gone", 400: "failed", 429: "failed", 500: "failed"} {
		f.push.setStatus(status)
		equal(t, f.statuses(t, []map[string]any{f.message("/x", newKeys(t), map[string]string{})}), []string{want})
	}
}

func TestKeepsTheOrderWhenOneMessageFails(t *testing.T) {
	f := newFixture(t)
	dead := f.message("/dead", newKeys(t), map[string]string{})
	dead["subscription"].(map[string]any)["endpoint"] = "https://127.0.0.1:1/dead"
	equal(t, f.statuses(t, []map[string]any{
		f.message("/a", newKeys(t), map[string]string{}),
		dead,
		f.message("/c", newKeys(t), map[string]string{}),
	}), []string{"ok", "failed", "ok"})
}

func TestFailsMalformedMessagesWithoutSendingThem(t *testing.T) {
	f := newFixture(t)
	noKeys := f.message("/x", newKeys(t), map[string]string{})
	delete(noKeys["subscription"].(map[string]any), "keys")
	noPayload := f.message("/x", newKeys(t), nil)
	delete(noPayload, "payload")
	oversize := f.message("/x", newKeys(t), strings.Repeat("x", 4000))
	equal(t, f.statuses(t, []map[string]any{noKeys, noPayload, oversize}), []string{"failed", "failed", "failed"})
	if f.push.count() != 0 {
		t.Error("something was sent")
	}
}

func TestRefusesAddressesInsideTheHelpersNetworkUnlessTold(t *testing.T) {
	strict := NewHandler(Config{Secret: secret, Subject: "mailto:a@b.c", PublicKey: "k", PrivateKey: "p"})
	f := fixture{handler: strict}
	k := newKeys(t).json()
	endpoints := []string{
		"http://push.example.com/plain", "https://127.0.0.1/x", "https://[::1]/x",
		"https://localhost/x", "https://10.0.0.5/x", "not a url",
	}
	var messages []map[string]any
	for _, endpoint := range endpoints {
		messages = append(messages, map[string]any{
			"subscription": map[string]any{"endpoint": endpoint, "keys": k},
			"payload":      map[string]string{},
		})
	}
	want := make([]string, len(endpoints))
	for i := range want {
		want[i] = "failed"
	}
	equal(t, f.statuses(t, messages), want)
}

func TestChecksTheShapeOfTheBatch(t *testing.T) {
	f := newFixture(t)
	tooMany := make([]map[string]any, maxMessages+1)
	for i := range tooMany {
		tooMany[i] = f.message("/x", newKeys(t), map[string]string{})
	}
	for name, body := range map[string]any{
		"empty":    map[string]any{"messages": []any{}},
		"too many": map[string]any{"messages": tooMany},
		"no list":  map[string]any{},
		"not JSON": "nope",
	} {
		if code, _ := f.post(t, body, secret); code != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400", name, code)
		}
	}
	if f.push.count() != 0 {
		t.Error("something was sent")
	}
}

func TestHoldsADelayedBatchUntilItsTimeComes(t *testing.T) {
	var waited time.Duration
	var later func()
	f := newFixtureWith(t, func(d time.Duration, run func()) { waited, later = d, run })
	device := newKeys(t)
	body := map[string]any{"messages": []map[string]any{f.message("/later", device, "in a while")}, "delay": 30}

	code, out := f.post(t, body, secret)
	if code != http.StatusAccepted || string(out["queued"]) != "1" {
		t.Fatalf("status %d, queued %s", code, out["queued"])
	}
	if waited != 30*time.Second || f.push.count() != 0 {
		t.Fatalf("waited %v, sent %d", waited, f.push.count())
	}
	later()
	if got := device.decrypt(t, f.push.last(t).body); got != "in a while" {
		t.Errorf("payload %q", got)
	}
}

func TestBoundsTheDelayAndWhatWaits(t *testing.T) {
	var pending []func()
	f := newFixtureWith(t, func(_ time.Duration, run func()) { pending = append(pending, run) })
	one := []map[string]any{f.message("/x", newKeys(t), "x")}
	for _, delay := range []int{-1, 61} {
		if code, _ := f.post(t, map[string]any{"messages": one, "delay": delay}, secret); code != http.StatusBadRequest {
			t.Errorf("delay %d: status %d, want 400", delay, code)
		}
	}

	batch := make([]map[string]any, maxMessages)
	for i := range batch {
		batch[i] = one[0]
	}
	for range maxWaiting / maxMessages {
		if code, _ := f.post(t, map[string]any{"messages": batch, "delay": 1}, secret); code != http.StatusAccepted {
			t.Fatalf("status %d, want 202", code)
		}
	}
	if code, _ := f.post(t, map[string]any{"messages": one, "delay": 1}, secret); code != http.StatusServiceUnavailable {
		t.Errorf("over the cap: status %d, want 503", code)
	}
	pending[0]()
	if code, _ := f.post(t, map[string]any{"messages": one, "delay": 1}, secret); code != http.StatusAccepted {
		t.Errorf("after a batch went: status %d, want 202", code)
	}
}

func TestAnswersTheHealthCheckAndNothingElse(t *testing.T) {
	f := newFixture(t)
	for path, want := range map[string]int{"/healthz": 200, "/other": 404, "/send": 405} {
		response := httptest.NewRecorder()
		f.handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != want {
			t.Errorf("GET %s: %d, want %d", path, response.Code, want)
		}
	}
}

func TestConfigFromEnv(t *testing.T) {
	full := map[string]string{
		"PUSH_SERVICE_SECRET": " s ", "VAPID_PUBLIC_KEY": "pub", "VAPID_PRIVATE_KEY": "priv", "VAPID_SUBJECT": "mailto:a@b.c",
	}
	lookup := func(env map[string]string) func(string) string {
		return func(name string) string { return env[name] }
	}
	cfg, err := configFromEnv(lookup(full))
	if err != nil || cfg.Secret != "s" || cfg.Subject != "mailto:a@b.c" {
		t.Fatalf("got %+v, %v", cfg, err)
	}
	if _, err := configFromEnv(lookup(map[string]string{"PUSH_SERVICE_SECRET": "s"})); err == nil ||
		!strings.Contains(err.Error(), "VAPID_PRIVATE_KEY") {
		t.Errorf("missing variables: %v", err)
	}
	full["VAPID_SUBJECT"] = "ops@example.com"
	if _, err := configFromEnv(lookup(full)); err == nil {
		t.Error("a subject without mailto: or https:// was accepted")
	}
	full["VAPID_SUBJECT"] = "https://example.com/contact"
	if _, err := configFromEnv(lookup(full)); err != nil {
		t.Errorf("an https subject was refused: %v", err)
	}
}

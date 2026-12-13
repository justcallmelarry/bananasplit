// The bananasplit push helper: signs the VAPID request and encrypts the payload of web push
// messages, which PocketBase's JSVM cannot do. See docs/configuration.md, "Web push".
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "keys":
			printKeys()
			return
		case "healthcheck":
			os.Exit(healthcheck(listenPort(os.Getenv("PORT"))))
		}
	}

	cfg, err := configFromEnv(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	port := listenPort(os.Getenv("PORT"))

	server := &http.Server{
		Addr:              ":" + port,
		Handler:           NewHandler(cfg),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      2 * time.Minute,
	}
	stop, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	go func() {
		<-stop.Done()
		shutdown, done := context.WithTimeout(context.Background(), 10*time.Second)
		defer done()
		_ = server.Shutdown(shutdown)
	}()

	log.Printf("bananasplit-push listening on :%s", port)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

func listenPort(value string) string {
	if port := strings.TrimSpace(value); port != "" {
		return port
	}
	return "8080"
}

// healthcheck is for the container's HEALTHCHECK: the image has no shell, wget or curl.
func healthcheck(port string) int {
	client := &http.Client{Timeout: 3 * time.Second}
	response, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		return 1
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func printKeys() {
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n", public, private)
}

func configFromEnv(getenv func(string) string) (Config, error) {
	value := func(name string) string { return strings.TrimSpace(getenv(name)) }
	cfg := Config{
		Secret:     value("PUSH_SERVICE_SECRET"),
		Subject:    value("VAPID_SUBJECT"),
		PublicKey:  value("VAPID_PUBLIC_KEY"),
		PrivateKey: value("VAPID_PRIVATE_KEY"),
	}
	var missing []string
	for name, set := range map[string]string{
		"PUSH_SERVICE_SECRET": cfg.Secret,
		"VAPID_PUBLIC_KEY":    cfg.PublicKey,
		"VAPID_PRIVATE_KEY":   cfg.PrivateKey,
		"VAPID_SUBJECT":       cfg.Subject,
	} {
		if set == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		return cfg, fmt.Errorf("missing environment variables: %s", strings.Join(missing, ", "))
	}
	if !strings.HasPrefix(cfg.Subject, "mailto:") && !strings.HasPrefix(cfg.Subject, "https://") {
		return cfg, errors.New("VAPID_SUBJECT must start with mailto: or https://")
	}
	return cfg, nil
}

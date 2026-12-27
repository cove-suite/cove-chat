package tests

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"cove/backend/internal/config"
)

func limitsEnv(t *testing.T, u config.UploadsConfig, signups int) *adminEnv {
	t.Helper()
	e := newAdminEnv(t, "open")
	e.settings.SetUploads(u, signups)
	e.handler.Uploads = e.handler.NewUploadGuard()
	return e
}

func TestUploadLimits_PerAccount(t *testing.T) {
	t.Parallel()
	e := limitsEnv(t, config.UploadsConfig{TotalGB: 1, UserTotalMB: 3, UserDailyMB: 2}, 0)
	tok := registerAndLogin(t, e.srv, "uploader", testPassword)
	part := make([]byte, 900<<10)
	for i := range 2 {
		if r := uploadMultipart(t, e.srv.URL, tok, part); r.StatusCode != http.StatusCreated {
			t.Fatalf("upload %d = %d: %s", i, r.StatusCode, rawBody(t, r))
		}
	}
	r := uploadMultipart(t, e.srv.URL, tok, part)
	if body := rawBody(t, r); r.StatusCode != http.StatusRequestEntityTooLarge || !strings.Contains(body, "apiErrors.upload_user_daily: 2") {
		t.Fatalf("over the daily share: %d %s", r.StatusCode, body)
	}
	// Another account has a share of its own.
	other := registerAndLogin(t, e.srv, "uploader2", testPassword)
	if r := uploadMultipart(t, e.srv.URL, other, part); r.StatusCode != http.StatusCreated {
		t.Fatalf("other account = %d", r.StatusCode)
	}
	e.settings.SetUploads(config.UploadsConfig{UserTotalMB: 2}, 0)
	r = uploadMultipart(t, e.srv.URL, tok, part)
	if body := rawBody(t, r); r.StatusCode != http.StatusRequestEntityTooLarge || !strings.Contains(body, "apiErrors.upload_user_full: 2") {
		t.Fatalf("over the account's share: %d %s", r.StatusCode, body)
	}
}

func TestUploadLimits_DiskFloorPausesUploads(t *testing.T) {
	t.Parallel()
	e := limitsEnv(t, config.UploadsConfig{MinFreeDiskGB: 1 << 20}, 0)
	tok := registerAndLogin(t, e.srv, "uploader", testPassword)
	// The upload folder must exist for its disk to be measured.
	if _, _, err := e.handler.Storage.Save("first", strings.NewReader("x")); err != nil {
		t.Fatal(err)
	}
	r := uploadMultipart(t, e.srv.URL, tok, []byte("data"))
	if body := rawBody(t, r); r.StatusCode != http.StatusInsufficientStorage || !strings.Contains(body, "apiErrors.upload_server_full") {
		t.Fatalf("disk almost full: %d %s", r.StatusCode, body)
	}
}

func TestSignupsPerAddress(t *testing.T) {
	t.Parallel()
	e := limitsEnv(t, config.UploadsConfig{}, 2)
	// The first account is the owner and does not count; a taken username does not cost a try.
	if got := e.register(t, "person0", ""); got != http.StatusCreated {
		t.Fatalf("owner = %d", got)
	}
	for range 4 {
		if got := e.register(t, "person0", ""); got != http.StatusConflict {
			t.Fatalf("taken name = %d", got)
		}
	}
	for i := 1; i <= 3; i++ {
		want := http.StatusCreated
		if i == 3 {
			want = http.StatusTooManyRequests
		}
		if got := e.register(t, "person"+strconv.Itoa(i), ""); got != want {
			t.Fatalf("sign-up %d = %d, want %d", i, got, want)
		}
	}
}

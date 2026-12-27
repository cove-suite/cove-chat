package api

import (
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"time"

	"cove/backend/internal/config"
	"cove/backend/internal/logger"
	"cove/backend/internal/middleware"
	"cove/backend/internal/quota"
	"cove/backend/internal/storage"
)

const (
	mib = int64(1) << 20
	gib = int64(1) << 30
)

// NewUploadGuard builds the guard that keeps uploaded files inside the [uploads] limits.
func (h *Handler) NewUploadGuard() *quota.Guard {
	return &quota.Guard{
		Files: h.Store.EachFileSize,
		Limits: func() quota.Limits {
			if h.Settings == nil {
				return quota.Limits{}
			}
			u, _ := h.Settings.Uploads()
			return quota.Limits{
				Total: int64(u.TotalGB) * gib, MinFree: int64(u.MinFreeDiskGB) * gib,
				UserTotal: int64(u.UserTotalMB) * mib, UserDay: int64(u.UserDailyMB) * mib,
			}
		},
		Free: func() (int64, bool) {
			local, ok := h.Storage.(*storage.FileSystemStorage)
			if !ok {
				return 0, false
			}
			return quota.FreeSpace(local.BaseDir)
		},
		Notify: func(n quota.Notice, used, limit int64) {
			text := fmt.Sprintf("Uploaded files take %.1f GB of the %d GB they may use. When it is full, nobody can upload "+
				"files until some are deleted or the limit is raised under Settings → Admin → Settings.", float64(used)/float64(gib), limit/gib)
			if n == quota.NoticeDiskLow {
				text = fmt.Sprintf("Uploads are paused: the server's disk has less than %d GB free. Messages still work. "+
					"Free some space on the server to let people upload again.", limit/gib)
			}
			if _, err := h.notifyAdmins(text); err != nil {
				logger.Warnf("uploads: could not tell the admins about the space: %v", err)
			}
		},
	}
}

// reserveUpload holds space for a file of owner. When it does not fit, it answers the request and returns ok false.
func (h *Handler) reserveUpload(w http.ResponseWriter, owner string, size int64) (done func(stored bool), ok bool) {
	done, err := h.Uploads.Reserve(owner, max(size, 0), time.Now())
	if err == nil {
		return done, true
	}
	var u config.UploadsConfig
	if h.Settings != nil {
		u, _ = h.Settings.Uploads()
	}
	switch {
	case errors.Is(err, quota.ErrUserFull):
		writeError(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("apiErrors.upload_user_full: %d", u.UserTotalMB))
	case errors.Is(err, quota.ErrUserDay):
		writeError(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("apiErrors.upload_user_daily: %d", u.UserDailyMB))
	case errors.Is(err, quota.ErrServerFull), errors.Is(err, quota.ErrDiskLow):
		writeError(w, http.StatusInsufficientStorage, "apiErrors.upload_server_full")
	default:
		writeInternal(w, "upload limits", err, "apiErrors.upload_save_failed")
	}
	return nil, false
}

// takeSignup counts a sign-up against registration.signups_per_ip_per_day. giveBack undoes it when no account was
// made, so a taken username does not cost a try.
func (h *Handler) takeSignup(r *http.Request) (giveBack func(), ok bool) {
	if h.Settings == nil {
		return func() {}, true
	}
	_, limit := h.Settings.Uploads()
	from := signupSource(middleware.ClientIP(r))
	if !h.signups.allow(from, limit, time.Now()) {
		return nil, false
	}
	return func() { h.signups.giveBack(from) }, true
}

// signupSource is what sign-ups are counted by: an IPv4 address, or the /64 network of an IPv6 address, because one
// home has a whole /64 to pick addresses from.
func signupSource(ip string) string {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return ip
	}
	if a = a.Unmap().WithZone(""); a.Is4() {
		return a.String()
	}
	if p, err := a.Prefix(64); err == nil {
		return p.String()
	}
	return ip
}

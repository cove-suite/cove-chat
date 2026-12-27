package config

import "fmt"

// UploadsConfig limits the space uploaded files may take. Every value is 0 (no limit) by default.
type UploadsConfig struct {
	// TotalGB is the space all uploaded files together may take.
	TotalGB int `toml:"total_gb"`
	// UserTotalMB is the space one account's files may take; deleting files gives it back.
	UserTotalMB int `toml:"user_total_mb"`
	// UserDailyMB is how much one account may upload in any 24 hours.
	UserDailyMB int `toml:"user_daily_mb"`
	// MinFreeDiskGB pauses uploads while the disk has less free space than this, whatever fills it. Local storage only.
	MinFreeDiskGB int `toml:"min_free_disk_gb"`
}

// Most a limit can be set to.
const (
	maxUploadsGB        = 1 << 20
	maxUploadsMB        = 1 << 30
	maxSignupsPerIPADay = 100000
)

func (u UploadsConfig) validate() error {
	for _, l := range []struct {
		key      string
		val, max int
	}{
		{"total_gb", u.TotalGB, maxUploadsGB}, {"user_total_mb", u.UserTotalMB, maxUploadsMB},
		{"user_daily_mb", u.UserDailyMB, maxUploadsMB}, {"min_free_disk_gb", u.MinFreeDiskGB, maxUploadsGB},
	} {
		if l.val < 0 || l.val > l.max {
			return fmt.Errorf("config: uploads.%s must be 0 (no limit) to %d, got %d", l.key, l.max, l.val)
		}
	}
	return nil
}

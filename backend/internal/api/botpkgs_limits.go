package api

import (
	"encoding/json"
	"net/http"
	"strconv"

	"cove/backend/internal/apistd"
	"cove/backend/internal/config"
	"cove/backend/internal/models"
)

// BotLimitRange is what one limit of a code bot may be overridden with.
type BotLimitRange struct {
	Min int `json:"min"`
	Max int `json:"max"`
}

// BotLimitRanges is the range of every limit; the maximums are the server's own (bots.uploads.max_*).
type BotLimitRanges struct {
	CallMS          BotLimitRange `json:"call_ms"`
	MemoryMB        BotLimitRange `json:"memory_mb"`
	CallsPerMinute  BotLimitRange `json:"calls_per_minute"`
	CPUSecPerMinute BotLimitRange `json:"cpu_sec_per_minute"`
	StorageKB       BotLimitRange `json:"storage_kb"`
	HTTPPerMinute   BotLimitRange `json:"http_per_minute"`
}

// BotLimitsPatch is the `limits` of a PATCH: a positive value sets an override, 0 clears it, absent leaves it.
type BotLimitsPatch struct {
	CallMS          *int `json:"call_ms,omitempty"`
	MemoryMB        *int `json:"memory_mb,omitempty"`
	CallsPerMinute  *int `json:"calls_per_minute,omitempty"`
	CPUSecPerMinute *int `json:"cpu_sec_per_minute,omitempty"`
	StorageKB       *int `json:"storage_kb,omitempty"`
	HTTPPerMinute   *int `json:"http_per_minute,omitempty"`
}

// limitRange takes the minimum from the settings schema of the matching server maximum.
func limitRange(name string, max int) BotLimitRange {
	s, _ := config.LookupSetting("bots.uploads.max_" + name)
	return BotLimitRange{Min: int(s.Min), Max: max}
}

func limitRanges(c config.BotUploadsConfig) BotLimitRanges {
	return BotLimitRanges{
		CallMS:          limitRange("call_ms", c.MaxCallMS),
		MemoryMB:        limitRange("memory_mb", c.MaxMemoryMB),
		CallsPerMinute:  limitRange("calls_per_minute", c.MaxCallsPerMinute),
		CPUSecPerMinute: limitRange("cpu_sec_per_minute", c.MaxCPUSecPerMinute),
		StorageKB:       limitRange("storage_kb", c.MaxStorageKB),
		HTTPPerMinute:   limitRange("http_per_minute", c.MaxHTTPPerMinute),
	}
}

// patchedLimits is the record's override with the patch applied (nil when nothing is overridden any more). A value
// outside its range is refused, not adjusted; the refusal is written and ok is false.
func (h *Handler) patchedLimits(w http.ResponseWriter, rec *models.BotPackage, p BotLimitsPatch) (*models.BotLimitOverride, bool) {
	var o models.BotLimitOverride
	if rec.LimitOverride != nil {
		o = *rec.LimitOverride
	}
	r := limitRanges(h.uploadPolicy())
	for _, f := range []struct {
		name  string
		value *int
		dst   *int
		span  BotLimitRange
	}{
		{"call_ms", p.CallMS, &o.CallMS, r.CallMS},
		{"memory_mb", p.MemoryMB, &o.MemoryMB, r.MemoryMB},
		{"calls_per_minute", p.CallsPerMinute, &o.CallsPerMinute, r.CallsPerMinute},
		{"cpu_sec_per_minute", p.CPUSecPerMinute, &o.CPUSecPerMinute, r.CPUSecPerMinute},
		{"storage_kb", p.StorageKB, &o.StorageKB, r.StorageKB},
		{"http_per_minute", p.HTTPPerMinute, &o.HTTPPerMinute, r.HTTPPerMinute},
	} {
		if f.value == nil {
			continue
		}
		v := *f.value
		if v != 0 && (v < f.span.Min || v > f.span.Max) {
			apistd.WriteError(w, http.StatusBadRequest, apistd.CodeValidationFailed, "admin.errors.bot_limit_out_of_range",
				map[string]string{"field": f.name, "min": strconv.Itoa(f.span.Min), "max": strconv.Itoa(f.span.Max)})
			return nil, false
		}
		if v != 0 && f.name == "storage_kb" && rec.Approved.StorageKB <= 0 {
			apistd.WriteError(w, http.StatusBadRequest, apistd.CodeValidationFailed, "admin.errors.bot_limit_no_storage",
				map[string]string{"field": f.name})
			return nil, false
		}
		*f.dst = v
	}
	if o == (models.BotLimitOverride{}) {
		return nil, true
	}
	return &o, true
}

// limitsNote is the audit detail of the overrides in effect.
func limitsNote(o *models.BotLimitOverride) string {
	if o == nil {
		return " (package limits)"
	}
	raw, _ := json.Marshal(o)
	return " " + string(raw)
}

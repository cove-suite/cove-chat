//go:build !wasip1

package covebot

import (
	"encoding/json"
	"errors"
)

func getMember(req any) ([]byte, error) {
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	return hostCall("get_member", body)
}

func init() {
	hostCall = func(string, []byte) ([]byte, error) {
		return nil, errors.New("covebot: not running inside Cove; use SetTestHost in tests")
	}
}

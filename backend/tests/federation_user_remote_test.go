package tests

import "testing"

// GET /api/users/{id} says whether the account lives on another server; clients draw the server name and hide
// "Add friend" from it (a contact card of a remote person).
func TestFederation_GetUserMarksRemoteAccounts(t *testing.T) {
	t.Parallel()
	a, b := fedPair(t)
	alice, bob := a.user("alice"), b.user("bob")
	carol := a.user("carol")

	var found struct {
		ID string `json:"id"`
	}
	if code := alice.do("GET", "/api/federation/lookup?address=bob@"+b.domain, nil, &found); code != 200 {
		t.Fatalf("lookup: %d", code)
	}
	_ = bob
	var remote, local struct {
		Domain   string `json:"domain"`
		IsRemote bool   `json:"is_remote"`
	}
	if code := carol.do("GET", "/api/users/"+found.ID, nil, &remote); code != 200 {
		t.Fatalf("get remote user: %d", code)
	}
	if !remote.IsRemote || remote.Domain != b.domain {
		t.Errorf("remote account = %+v, want is_remote on %s", remote, b.domain)
	}
	if code := carol.do("GET", "/api/users/"+alice.id, nil, &local); code != 200 {
		t.Fatalf("get local user: %d", code)
	}
	if local.IsRemote {
		t.Errorf("local account marked remote: %+v", local)
	}
}

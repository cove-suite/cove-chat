package botrt

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/models"
)

// blockingServices makes the bot's send_message host call wait inside the host, the way a real one does when it
// publishes an event (and so reaches the dispatcher) or waits on the database.
type blockingServices struct {
	*fakeServices
	entered chan struct{} // closed when the host call started
	proceed chan struct{} // closed by the test (release) to let it go on
	once    sync.Once
	during  func() // runs after proceed, still inside the host call
}

func (b *blockingServices) release() { b.once.Do(func() { close(b.proceed) }) }

func (b *blockingServices) Send(bot, ch, text, replyTo, format string) (string, error) {
	close(b.entered)
	<-b.proceed
	if b.during != nil {
		b.during()
	}
	return b.fakeServices.Send(bot, ch, text, replyTo, format)
}

// usageRunner builds a runner around a live instance without a store, the way Manager.dispatch would register it.
func usageRunner(t *testing.T, svc Services, queue int) (*Manager, *runner, *Instance) {
	t.Helper()
	m := &Manager{runners: map[string]*runner{}}
	m.QueueSize = queue
	r := &runner{m: m, botID: "b1", q: make(chan queued, queue), quit: make(chan struct{}), done: make(chan struct{}), logTokens: 40}
	inst := newTestInstance(t, svc, nil, sendPerm, defaultLimits)
	inst.st.logf = r.guestLog
	r.inst = inst
	m.runners["b1"] = r
	return m, r, inst
}

func within[T any](t *testing.T, d time.Duration, what string, f func() T) T {
	t.Helper()
	ch := make(chan T, 1)
	go func() { ch <- f() }()
	select {
	case v := <-ch:
		return v
	case <-time.After(d):
		t.Fatalf("%s did not return within %v: the admin list would hang forever", what, d)
		var zero T
		return zero
	}
}

// Usage must answer while a bot call is in flight (the call holds the instance lock for the whole event).
func TestUsage_AnswersWhileACallIsInFlight(t *testing.T) {
	svc := &blockingServices{fakeServices: &fakeServices{}, entered: make(chan struct{}), proceed: make(chan struct{})}
	m, _, inst := usageRunner(t, svc, 1)
	t.Cleanup(svc.release) // a failing test must not leave the call blocked: Close waits for it
	done := make(chan error, 1)
	go func() {
		_, err := inst.CallWall(context.Background(), cmdEvent("say", "hi"), 5*time.Second, 30*time.Second)
		done <- err
	}()
	<-svc.entered
	within(t, time.Second, "Usage", func() models.BotUsage { return m.Usage("b1") })
	svc.release()
	if err := <-done; err != nil {
		t.Fatalf("call: %v", err)
	}
}

// The cycle: Usage holds the runner lock and waits for the instance, while the call that holds the instance does a host
// action that publishes an event for the same bot, finds its queue full and waits for the runner lock.
func TestUsage_NoLockCycleWithDispatchOnAFullQueue(t *testing.T) {
	svc := &blockingServices{fakeServices: &fakeServices{}, entered: make(chan struct{}), proceed: make(chan struct{})}
	m, r, inst := usageRunner(t, svc, 1)
	t.Cleanup(svc.release)
	r.q <- queued{eventType: "message.create", payload: json.RawMessage(`{}`)} // the queue is full
	svc.during = func() { m.dispatch("b1", "message.create", json.RawMessage(`{}`)) }
	done := make(chan error, 1)
	go func() {
		_, err := inst.CallWall(context.Background(), cmdEvent("say", "hi"), 5*time.Second, 30*time.Second)
		done <- err
	}()
	<-svc.entered
	usage := make(chan models.BotUsage, 1)
	go func() { usage <- m.Usage("b1") }() // old code: takes r.mu, then waits for the instance
	time.Sleep(200 * time.Millisecond)
	svc.release() // the host call now dispatches into the full queue
	select {
	case <-usage:
	case <-time.After(time.Second):
		t.Fatal("Usage did not return within 1s: runner lock and instance lock are held in opposite orders")
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("call: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the bot call never finished: dispatch waits on a lock held by Usage")
	}
	if got := m.Usage("b1").Dropped; got != 1 {
		t.Fatalf("dropped = %d, want 1", got)
	}
}

// A cancelled event must not wait for ever for a CPU slot when it takes one again after a fetch.
func TestYield_ReacquireRespectsTheEventContext(t *testing.T) {
	sem := make(chan struct{}, 1)
	sem <- struct{}{} // all slots are busy
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if got := within(t, time.Second, "taking a slot with a cancelled context", func() bool { return acquireSlot(ctx, sem) }); got {
		t.Fatal("a cancelled event took a slot")
	}
	<-sem
	if !acquireSlot(context.Background(), sem) {
		t.Fatal("a free slot was not taken")
	}
}

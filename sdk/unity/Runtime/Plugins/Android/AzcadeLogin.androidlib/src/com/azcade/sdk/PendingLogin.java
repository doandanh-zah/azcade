package com.azcade.sdk;

// Process-memory only. No Bundle, preferences, disk or process-restoration state.
final class PendingLogin {
    private String id;
    private long deadline;
    private String result;
    synchronized boolean begin(String nextId, long now) {
        if (id != null && now < deadline) return false;
        id = nextId; deadline = now + 120000L; result = null; return true;
    }
    synchronized boolean active(String attempt, long now) {
        if (id != null && now >= deadline) clear();
        return id != null && id.equals(attempt);
    }
    synchronized boolean deliver(String attempt, long now, String value) {
        if (!active(attempt, now) || result != null) return false;
        result = value; return true;
    }
    synchronized String take(String attempt, long now) {
        if (!active(attempt, now) || result == null) return null;
        String value = result; clear(); return value;
    }
    synchronized void cancel(String attempt) { if (id != null && id.equals(attempt)) clear(); }
    private void clear() { id = null; result = null; deadline = 0; }
}

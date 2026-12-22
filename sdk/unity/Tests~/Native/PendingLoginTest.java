package com.azcade.sdk;

public final class PendingLoginTest {
    public static void main(String[] args) {
        PendingLogin coordinator = new PendingLogin();
        assert coordinator.begin("first", 0);
        assert !coordinator.begin("concurrent", 1);
        // A replacement Activity uses the same process coordinator and attempt ID.
        PendingLogin recreatedActivityCoordinator = coordinator;
        assert recreatedActivityCoordinator.active("first", 10);
        assert !recreatedActivityCoordinator.active("other", 10);
        assert coordinator.deliver("first", 20, "candidate");
        assert !coordinator.deliver("first", 21, "duplicate");
        assert "candidate".equals(coordinator.take("first", 22));
        assert coordinator.take("first", 23) == null;
        assert coordinator.begin("cancelled", 100);
        coordinator.cancel("cancelled");
        assert !coordinator.deliver("cancelled", 101, "late");
        assert coordinator.begin("timeout", 200);
        assert !coordinator.deliver("timeout", 120200, "late");
        assert !new PendingLogin().active("old-process", 0);
        assert coordinator.begin("new", 120300);
        coordinator.cancel("old");
        assert coordinator.active("new", 120301);
        assert !coordinator.deliver("old", 120301, "late");
        System.out.println("PASS: process-memory pending coordinator assertions");
    }
}

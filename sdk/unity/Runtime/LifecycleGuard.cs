using System;
using System.Diagnostics;

namespace AzcadeSdk
{
    public sealed class LifecycleGuard
    {
        private readonly Func<double> now;
        private double previous;
        private double elapsed;
        private bool focused = true;
        private bool paused;
        public LifecycleGuard(Func<double> monotonicSeconds = null)
        { now = monotonicSeconds ?? (() => (double)Stopwatch.GetTimestamp() / Stopwatch.Frequency); previous = now(); }
        public double ActiveSeconds { get { Update(); return elapsed; } }
        private void Update()
        { var current = now(); if (focused && !paused) elapsed += Math.Max(0, current - previous); previous = current; }
        public void SetFocus(bool value) { Update(); focused = value; }
        public void SetPaused(bool value) { Update(); paused = value; }
    }
}

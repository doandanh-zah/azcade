using System;
using Newtonsoft.Json;

namespace AzcadeSdk
{
    public enum RoundOutcome { Win, Loss, Complete }
    public enum RoundStatus { Confirmed, Rejected, CapReached }
    public sealed class RoundSubmission
    {
        public RoundOutcome Outcome { get; }
        public long Score { get; }
        public object Evidence { get; }
        public RoundSubmission(RoundOutcome outcome, long score, object evidence)
        { Outcome = outcome; Score = score; Evidence = evidence; }
    }
    public sealed class SdkIdentity
    {
        public string Wallet { get; }
        public string SgtMint { get; }
        public bool SeekerVerified { get; }
        internal SdkIdentity(string wallet, string sgtMint, bool seekerVerified)
        { Wallet = wallet; SgtMint = sgtMint; SeekerVerified = seekerVerified; }
    }
    public sealed class RoundSession
    {
        public string RoundId { get; }
        public string GameId { get; }
        public DateTimeOffset StartedAt { get; }
        public DateTimeOffset ExpiresAt { get; }
        internal RoundSession(string id, string game, DateTimeOffset start, DateTimeOffset end)
        { RoundId = id; GameId = game; StartedAt = start; ExpiresAt = end; }
    }
    public sealed class AzcSummary
    {
        public long Balance { get; }
        public long EarnedToday { get; }
        public long DailyCap { get; }
        internal AzcSummary(long balance, long earned, long cap)
        { Balance = balance; EarnedToday = earned; DailyCap = cap; }
    }
    public sealed class AzcGrant
    {
        public long Requested { get; }
        public long Awarded { get; }
        public bool CapReached { get; }
        public bool SeekerVerified { get; }
        public AzcSummary Azc { get; }
        internal AzcGrant(long requested, long awarded, bool cap, bool verified, AzcSummary azc)
        { Requested = requested; Awarded = awarded; CapReached = cap; SeekerVerified = verified; Azc = azc; }
    }
    public sealed class RoundResult
    {
        public RoundStatus Status { get; }
        public string RoundId { get; }
        public AzcGrant Grant { get; }
        public AzcSummary Azc { get; }
        internal RoundResult(RoundStatus status, string id, AzcGrant grant = null, AzcSummary azc = null)
        { Status = status; RoundId = id; Grant = grant; Azc = azc; }
    }
    public sealed class PurchaseResult { private PurchaseResult() { } }
    public sealed class AzcadeNotSupportedException : NotSupportedException
    {
        public string Code { get; }
        public AzcadeNotSupportedException(string code) : base(code) { Code = code; }
    }
    public sealed class AzcadeApiException : Exception
    {
        public int HttpStatus { get; }
        public string Code { get; }
        public AzcadeApiException(int status, string code) : base(code) { HttpStatus = status; Code = code; }
    }
    public sealed class AzcadeTransportException : Exception
    { public AzcadeTransportException() : base("Request outcome is unknown. Do not retry start or exchange.") { } }
}

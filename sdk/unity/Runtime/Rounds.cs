using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Newtonsoft.Json.Serialization;

namespace AzcadeSdk
{
    public sealed partial class Azcade
    {
        public LifecycleGuard Lifecycle { get; } = new LifecycleGuard();
        private readonly Dictionary<string, RoundState> rounds = new Dictionary<string, RoundState>();
        private sealed class RoundState
        {
            internal RoundSession Session;
            internal string Nonce, Token, Body;
            internal JToken Claim;
            internal double Start;
            internal RoundResult Result;
            internal readonly SemaphoreSlim Gate = new SemaphoreSlim(1, 1);
        }
        public async Task<RoundSession> StartRoundAsync(CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var token = bearer ?? throw new InvalidOperationException("Accept a handoff first.");
            var body = ReadResponse(await transport.PostAsync("/v1/sdk/rounds/start", "{}", token, cancellationToken), 201);
            var id = Text(body, "sessionId"); var game = Text(body, "gameId"); var nonce = Text(body, "nonce");
            if (!Guid.TryParse(id, out _) || game != gameId || !Regex.IsMatch(nonce, @"^[0-9a-f]{32}\z"))
                throw new InvalidOperationException("Malformed round identity.");
            var start = Timestamp(body, "startedAt"); var end = Timestamp(body, "expiresAt");
            if (end <= start) throw new InvalidOperationException("Malformed round expiry.");
            var session = new RoundSession(id, game, start, end);
            rounds.Add(id, new RoundState { Session = session, Nonce = nonce, Token = token, Start = Lifecycle.ActiveSeconds });
            cancellationToken.ThrowIfCancellationRequested();
            return session;
        }
        public async Task<RoundResult> SubmitRoundAsync(string roundId, RoundSubmission submission, CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!rounds.TryGetValue(roundId ?? "", out var round)) throw new InvalidOperationException("Unknown round in this process.");
            var claim = Claim(submission);
            await round.Gate.WaitAsync(cancellationToken);
            try
            {
                if (round.Claim != null && !JToken.DeepEquals(round.Claim, claim))
                    throw new InvalidOperationException("Submission differs from the frozen round claim.");
                if (round.Claim == null)
                {
                    var milliseconds = Math.Floor((Lifecycle.ActiveSeconds - round.Start) * 1000);
                    if (milliseconds < 0 || milliseconds > int.MaxValue) throw new InvalidOperationException("Round duration is out of range.");
                    var envelope = (JObject)claim.DeepClone();
                    envelope["sessionId"] = roundId; envelope["nonce"] = round.Nonce; envelope["durationMs"] = (long)milliseconds;
                    var json = envelope.ToString(Formatting.None);
                    if (Encoding.UTF8.GetByteCount(json) > 16384) throw new ArgumentException("Request body exceeds 16384 UTF-8 bytes.");
                    round.Claim = claim.DeepClone(); round.Body = json;
                }
                if (round.Result != null) return round.Result;
                // No automatic retry. An explicit identical retry retains bytes, token, nonce and duration.
                var response = await transport.PostAsync("/v1/sdk/rounds/submit", round.Body, round.Token, cancellationToken);
                if (response.Status != 200 && response.Status != 422 && response.Status != 429)
                    ReadResponse(response, 200);
                var body = ParseObject(response);
                var error = ErrorCode(body);
                if (response.Status == 422 && error == "SESSION_REJECTED")
                {
                    RequireRound(body, roundId);
                    round.Result = new RoundResult(RoundStatus.Rejected, roundId);
                }
                else if (response.Status == 429 && error == "AZC_CAP_REACHED")
                {
                    RequireRound(body, roundId);
                    round.Result = new RoundResult(RoundStatus.CapReached, roundId, azc: Summary(body["azc"] as JObject));
                }
                else
                {
                    if (response.Status != 200) throw new AzcadeApiException(response.Status, error ?? "INVALID_RESPONSE");
                    RequireRound(body, roundId);
                    if (Text(body, "status") != "confirmed") throw new InvalidOperationException("Malformed round status.");
                    var grant = body["grant"] as JObject ?? throw new InvalidOperationException("Missing grant.");
                    round.Result = new RoundResult(RoundStatus.Confirmed, roundId, new AzcGrant(
                        Amount(grant, "requested"), Amount(grant, "awarded"), Boolean(grant, "capReached"),
                        Boolean(grant, "seekerVerified"), Summary(grant["azc"] as JObject)));
                }
                return round.Result;
            }
            finally { round.Gate.Release(); }
        }
        private static void RequireRound(JObject body, string id)
        { if (Text(body, "sessionId") != id) throw new InvalidOperationException("Round response mismatch."); }
        private static JObject ParseObject(SdkResponse response)
        {
            try { return JObject.Parse(response.Json); }
            catch (JsonException)
            {
                if (response.Status != 200) throw new AzcadeApiException(response.Status, "INVALID_RESPONSE");
                throw new AzcadeTransportException();
            }
        }
        private static DateTimeOffset Timestamp(JObject body, string key)
        {
            var value = body[key];
            if (value is JValue date && date.Type == JTokenType.Date)
            {
                if (date.Value is DateTimeOffset offset) return offset;
                if (date.Value is DateTime timestamp) return new DateTimeOffset(timestamp);
            }
            if (value == null || value.Type != JTokenType.String ||
                !DateTimeOffset.TryParse(value.ToString(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var result))
                throw new InvalidOperationException("Malformed timestamp.");
            return result;
        }
        private static long Amount(JObject body, string key)
        {
            if (body?[key]?.Type != JTokenType.Integer || !long.TryParse(body[key].ToString(), out var result) || result < 0 || result > 9007199254740991L)
                throw new InvalidOperationException("Malformed server amount.");
            return result;
        }
        private static AzcSummary Summary(JObject body) =>
            new AzcSummary(Amount(body, "balance"), Amount(body, "earnedToday"), Amount(body, "dailyCap"));
        private sealed class EvidenceResolver : DefaultContractResolver
        {
            protected override JsonContract CreateContract(Type type)
            {
                if (typeof(UnityEngine.Object).IsAssignableFrom(type)) throw new ArgumentException("Evidence must contain caller-owned DTOs, not Unity objects.");
                return base.CreateContract(type);
            }
        }
        private static JObject Claim(RoundSubmission submission)
        {
            if (submission == null || !Enum.IsDefined(typeof(RoundOutcome), submission.Outcome) || submission.Score < 0 || submission.Score > 9007199254740991L)
                throw new ArgumentException("Explicit outcome and JS-safe nonnegative score required.");
            JToken evidence;
            try
            {
                evidence = submission.Evidence == null ? JValue.CreateNull() : JToken.FromObject(submission.Evidence,
                    JsonSerializer.Create(new JsonSerializerSettings { ContractResolver = new EvidenceResolver(), ReferenceLoopHandling = ReferenceLoopHandling.Error, TypeNameHandling = TypeNameHandling.None }));
                ValidateEvidence(evidence);
                if (new UTF8Encoding(false, true).GetByteCount(evidence.ToString(Formatting.None)) > 4096)
                    throw new ArgumentException("Evidence exceeds 4096 UTF-8 bytes; backend JSONB normalization may impose a lower usable capacity.");
            }
            catch (JsonException) { throw new ArgumentException("Evidence must be finite, acyclic JSON DTO data."); }
            return new JObject { ["outcome"] = submission.Outcome.ToString().ToLowerInvariant(), ["score"] = submission.Score, ["evidence"] = evidence };
        }
        private static void ValidateEvidence(JToken token)
        {
            if (token.Type == JTokenType.Float)
            { var number = token.Value<double>(); if (double.IsNaN(number) || double.IsInfinity(number)) throw new ArgumentException("Evidence must be finite."); }
            if (token.Type == JTokenType.Undefined || token.Type == JTokenType.Raw || token.Type == JTokenType.Constructor)
                throw new ArgumentException("Unsupported JSON evidence.");
            foreach (var child in token.Children()) ValidateEvidence(child);
        }
    }
}

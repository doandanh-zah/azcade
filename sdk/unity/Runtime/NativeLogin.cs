using System;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace AzcadeSdk
{
    public sealed partial class Azcade
    {
        private static int nativeLoginInProgress;
        internal async Task<SdkIdentity> LoginNativeIntegrationAsync(AzcadeConfig config, string lobbyPackage,
            string lobbyActivity, string certificate, CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (Interlocked.CompareExchange(ref nativeLoginInProgress, 1, 0) != 0) throw new InvalidOperationException("LOGIN_IN_PROGRESS");
            try
            {
            if (config.GameID != gameId || config.GameSlug != gameSlug) Mismatch();
            var deadline = AndroidLoginBridge.ElapsedMilliseconds() + 120000L;
            var candidate = await AndroidLoginBridge.RequestCandidateAsync(config, lobbyPackage, lobbyActivity, certificate, cancellationToken);
            return await CompleteNativeCandidateAsync(candidate, AndroidLoginBridge.VerifyOwnRegistration,
                () => AndroidLoginBridge.ElapsedMilliseconds() < deadline, cancellationToken);
            }
            finally { Volatile.Write(ref nativeLoginInProgress, 0); }
        }
        // Internal integration seam only. Public LoginAsync remains hard-gated.
        internal async Task<SdkIdentity> CompleteNativeCandidateAsync(JObject candidate,
            Func<JObject, bool> verifyOwnRegistration, Func<bool> beforeDeadline, CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            CheckDeadline(beforeDeadline);
            RejectNativeError(candidate);
            if (!(transport is ISdkRegistrationTransport registry)) throw new AzcadeNotSupportedException("LOGIN_HANDOFF_UNAVAILABLE");
            if (candidate == null || Text(candidate, "gameId") != gameId || Text(candidate, "purpose") != "auth" ||
                Number(candidate, "protocolVersion") != 1 ||
                Text(candidate, "resultDataUri") != "azcade-game://" + gameSlug + "/login-result") Mismatch();
            var state = Text(candidate, "state"); var code = Text(candidate, "code");
            if (!Regex.IsMatch(state, @"^[0-9a-f]{64}\z") || !Regex.IsMatch(code, @"^[0-9a-f]{64}\z")) Mismatch();
            var version = Number(candidate, "registrationVersion");
            if (!DateTimeOffset.TryParse(Text(candidate, "expiresAt"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var expiry) || expiry <= DateTimeOffset.UtcNow) Mismatch();
            if (!attemptedCodes.Add(code)) throw new InvalidOperationException("Request a fresh handoff code.");
            // Never install or expose this tentative bearer before all checks finish.
            var exchange = ReadResponse(await transport.PostAsync("/v1/handoff/exchange",
                new JObject { ["code"] = code }.ToString(Newtonsoft.Json.Formatting.None), null, cancellationToken), 200);
            CheckDeadline(beforeDeadline);
            var binding = exchange["androidLogin"] as JObject;
            if (Text(exchange, "purpose") != "auth" || (exchange["payload"] as JObject)?["loginState"]?.Type != JTokenType.String ||
                exchange["payload"]["loginState"].Value<string>() != state || binding == null ||
                Number(binding, "protocolVersion") != 1 || Number(binding, "registrationVersion") != version) Mismatch();
            var tentative = Text(exchange, "sdkToken");
            var registration = ReadResponse(await registry.GetRegistrationAsync(gameId, tentative, cancellationToken), 200);
            cancellationToken.ThrowIfCancellationRequested(); CheckDeadline(beforeDeadline);
            if (Text(registration, "gameId") != gameId || Text(registration, "status") != "active" ||
                Number(registration, "registrationVersion") != version || Text(registration, "callbackTransport") != "activity-result-v1" ||
                Text(registration, "callerActivityClass") != "com.azcade.sdk.LoginBridgeActivity" ||
                Text(registration, "callbackDataUri") != "azcade-game://" + gameSlug + "/login-result" ||
                verifyOwnRegistration == null || !verifyOwnRegistration(registration)) Mismatch();
            var mintToken = exchange["sgtMint"];
            if (mintToken == null || (mintToken.Type != JTokenType.Null && mintToken.Type != JTokenType.String)) Mismatch();
            var mint = mintToken.Type == JTokenType.Null ? null : Text(exchange, "sgtMint");
            var verified = Boolean(exchange, "seekerVerified");
            if (verified != (mint != null)) Mismatch();
            var accepted = new SdkIdentity(Text(exchange, "wallet"), mint, verified);
            cancellationToken.ThrowIfCancellationRequested(); CheckDeadline(beforeDeadline);
            bearer = tentative; identity = accepted;
            return accepted;
        }
        private static void RejectNativeError(JObject candidate)
        {
            if (candidate?.Property("errorCode") == null) return;
            if (candidate.Count != 1) Mismatch();
            var error = Text(candidate, "errorCode");
            switch (error)
            {
                case "LOGIN_CANCELLED": throw new OperationCanceledException("Login cancelled in Lobby.");
                case "LOGIN_UNAVAILABLE": throw new AzcadeNotSupportedException("LOGIN_HANDOFF_UNAVAILABLE");
                case "LOGIN_REGISTRATION_CHANGED":
                case "LOGIN_AUTH_FAILED":
                case "LOGIN_CALLBACK_MISMATCH": throw new InvalidOperationException(error);
                default: Mismatch(); break;
            }
        }
        private static long Number(JObject body, string key)
        {
            if (body?[key]?.Type != JTokenType.Integer || !long.TryParse(body[key].ToString(), out var value) || value < 1 || value > 9007199254740991L)
                throw new InvalidOperationException("LOGIN_CALLBACK_MISMATCH");
            return value;
        }
        private static void CheckDeadline(Func<bool> predicate)
        { if (predicate == null || !predicate()) throw new AzcadeLoginTimeoutException(); }
        private static void Mismatch() => throw new InvalidOperationException("LOGIN_CALLBACK_MISMATCH");
    }
}

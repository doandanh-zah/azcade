using System;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class NativeRegistrationTests
    {
        private const string Game = "00000000-0000-4000-8000-000000000001";
        private static readonly string State = new string('a', 64);
        private AzcadeConfig config;
        private sealed class Transport : ISdkTransport, ISdkRegistrationTransport
        {
            public string StateValue = State;
            public long Version = 7;
            public string Status = "active";
            public int Reads;
            public Task<SdkResponse> PostAsync(string path, string json, string token, CancellationToken cancellationToken)
            {
                Assert.That(path, Is.EqualTo("/v1/handoff/exchange")); Assert.That(token, Is.Null);
                var body = new JObject { ["purpose"] = "auth", ["wallet"] = "SYNTHETIC_ONLY", ["sgtMint"] = null,
                    ["seekerVerified"] = false, ["sdkToken"] = "TENTATIVE_ONLY", ["payload"] = new JObject { ["loginState"] = StateValue },
                    ["androidLogin"] = new JObject { ["protocolVersion"] = 1, ["registrationVersion"] = 7 } };
                return Task.FromResult(new SdkResponse(200, body.ToString()));
            }
            public Task<SdkResponse> GetRegistrationAsync(string gameId, string token, CancellationToken cancellationToken)
            {
                Reads++; Assert.That(gameId, Is.EqualTo(Game)); Assert.That(token, Is.EqualTo("TENTATIVE_ONLY"));
                return Task.FromResult(new SdkResponse(200, new JObject { ["gameId"] = Game, ["status"] = Status,
                    ["registrationVersion"] = Version, ["callbackTransport"] = "activity-result-v1",
                    ["callerActivityClass"] = "com.azcade.sdk.LoginBridgeActivity", ["callbackDataUri"] = "azcade-game://sample-game/login-result" }.ToString()));
            }
        }
        [SetUp] public void Setup()
        { config = ScriptableObject.CreateInstance<AzcadeConfig>(); config.GameID = Game; config.GameSlug = "sample-game"; }
        [TearDown] public void Teardown() => UnityEngine.Object.DestroyImmediate(config);
        private static JObject Candidate() => new JObject { ["gameId"] = Game, ["purpose"] = "auth", ["protocolVersion"] = 1,
            ["state"] = State, ["code"] = new string('b', 64), ["registrationVersion"] = 7,
            ["expiresAt"] = DateTimeOffset.UtcNow.AddMinutes(1).ToString("O"), ["resultDataUri"] = "azcade-game://sample-game/login-result" };
        [Test] public async Task SessionRequiresFinalAuthenticatedReadAndOwnIdentityCheck()
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport); bool checkedOwn = false;
            var result = await sdk.CompleteNativeCandidateAsync(Candidate(), registration => { checkedOwn = true; return true; }, () => true);
            Assert.That(result.SeekerVerified, Is.False); Assert.That(transport.Reads, Is.EqualTo(1)); Assert.That(checkedOwn, Is.True);
        }
        [Test] public async Task LobbyCancellationNeverExchangesCode()
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport);
            try
            {
                await sdk.CompleteNativeCandidateAsync(new JObject { ["errorCode"] = "LOGIN_CANCELLED" }, registration => true, () => true);
                Assert.Fail("Cancellation was accepted.");
            }
            catch (OperationCanceledException) { }
            Assert.That(transport.Reads, Is.Zero);
        }
        [Test] public async Task LobbyUnavailableRemainsUnsupported()
        {
            var sdk = new Azcade(config, new Transport());
            try
            {
                await sdk.CompleteNativeCandidateAsync(new JObject { ["errorCode"] = "LOGIN_UNAVAILABLE" }, registration => true, () => true);
                Assert.Fail("Unavailable login was accepted.");
            }
            catch (AzcadeNotSupportedException error) { Assert.That(error.Code, Is.EqualTo("LOGIN_HANDOFF_UNAVAILABLE")); }
        }
        [TestCase("state")]
        [TestCase("version")]
        [TestCase("revoked")]
        [TestCase("certificate")]
        [TestCase("deadline")]
        public async Task InvalidCandidateOrRegistrationCannotInstallSession(string failure)
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport);
            if (failure == "state") transport.StateValue = new string('c', 64);
            if (failure == "version") transport.Version = 8;
            if (failure == "revoked") transport.Status = "revoked";
            try
            {
                await sdk.CompleteNativeCandidateAsync(Candidate(), registration => failure != "certificate", () => failure != "deadline");
                Assert.Fail("Invalid native identity was installed.");
            }
            catch (InvalidOperationException) { }
            catch (AzcadeLoginTimeoutException) { }
            try { await sdk.StartRoundAsync(); Assert.Fail("Round started without an accepted session."); }
            catch (InvalidOperationException) { }
        }
    }
}

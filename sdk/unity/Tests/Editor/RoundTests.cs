using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class RoundTests
    {
        private const string Id = "00000000-0000-4000-8000-000000000001";
        private AzcadeConfig config;
        private sealed class Transport : ISdkTransport
        {
            public readonly List<string> Bodies = new List<string>();
            public readonly Queue<object> Replies = new Queue<object>();
            public Task<SdkResponse> PostAsync(string path, string json, string token, CancellationToken cancellationToken)
            {
                Bodies.Add(json); var reply = Replies.Dequeue();
                return reply is Exception error ? Task.FromException<SdkResponse>(error) : Task.FromResult((SdkResponse)reply);
            }
        }
        [SetUp] public void Setup()
        { config = ScriptableObject.CreateInstance<AzcadeConfig>(); config.GameID = Id; config.GameSlug = "sample-game"; }
        [TearDown] public void Teardown() => UnityEngine.Object.DestroyImmediate(config);
        private async Task<Azcade> Started(Transport transport)
        {
            transport.Replies.Enqueue(new SdkResponse(200, "{\"purpose\":\"auth\",\"wallet\":\"synthetic-wallet\",\"sgtMint\":null,\"seekerVerified\":false,\"sdkToken\":\"synthetic-token\"}"));
            transport.Replies.Enqueue(new SdkResponse(201, "{\"sessionId\":\"" + Id + "\",\"gameId\":\"" + Id + "\",\"nonce\":\"00000000000000000000000000000000\",\"startedAt\":\"2026-12-22T00:00:00Z\",\"expiresAt\":\"2026-12-22T01:00:00Z\"}"));
            var sdk = new Azcade(config, transport); await sdk.AcceptHandoffAsync(new string('a', 64)); await sdk.StartRoundAsync(); return sdk;
        }
        [Test] public async Task StartDatesAreIndependentOfVietnameseCulture()
        {
            var previous = System.Globalization.CultureInfo.CurrentCulture;
            try
            {
                System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo("vi-VN");
                var sdk = await Started(new Transport());
                Assert.That(sdk, Is.Not.Null);
            }
            finally { System.Globalization.CultureInfo.CurrentCulture = previous; }
        }
        [Test] public void FocusAndPauseOverlapDoesNotDoubleCount()
        {
            double seconds = 0; var clock = new LifecycleGuard(() => seconds);
            seconds = 5; clock.SetFocus(false); seconds = 8; clock.SetPaused(true);
            seconds = 10; clock.SetFocus(true); seconds = 20; clock.SetPaused(false);
            seconds = 23; Assert.That(clock.ActiveSeconds, Is.EqualTo(8));
        }
        [Test] public async Task UncertaintyRetainsFrozenBodyAndRejectsChangedClaim()
        {
            var transport = new Transport(); var sdk = await Started(transport);
            var evidence = new JObject { ["checkpoint"] = 1 };
            transport.Replies.Enqueue(new AzcadeTransportException());
            try { await sdk.SubmitRoundAsync(Id, new RoundSubmission(RoundOutcome.Complete, 12, evidence)); Assert.Fail(); }
            catch (AzcadeTransportException) { }
            var frozen = transport.Bodies[2]; evidence["checkpoint"] = 2;
            try { await sdk.SubmitRoundAsync(Id, new RoundSubmission(RoundOutcome.Complete, 12, evidence)); Assert.Fail(); }
            catch (InvalidOperationException) { }
            transport.Replies.Enqueue(new SdkResponse(422, "{\"sessionId\":\"" + Id + "\",\"error\":{\"code\":\"SESSION_REJECTED\"}}"));
            var result = await sdk.SubmitRoundAsync(Id, new RoundSubmission(RoundOutcome.Complete, 12, new JObject { ["checkpoint"] = 1 }));
            Assert.That(result.Status, Is.EqualTo(RoundStatus.Rejected));
            Assert.That(transport.Bodies[3], Is.EqualTo(frozen));
        }
        [Test] public async Task EvidenceByteLimitAndFiniteNumbersAreCheckedBeforeSend()
        {
            var transport = new Transport(); var sdk = await Started(transport);
            foreach (var evidence in new object[] { new string('é', 2048), double.NaN, double.PositiveInfinity })
            {
                try { await sdk.SubmitRoundAsync(Id, new RoundSubmission(RoundOutcome.Win, 1, evidence)); Assert.Fail(); }
                catch (ArgumentException) { }
            }
            Assert.That(transport.Bodies.Count, Is.EqualTo(2));
        }
        [Test] public async Task MalformedRateLimitKeepsHttpStatus()
        {
            var transport = new Transport(); var sdk = await Started(transport);
            transport.Replies.Enqueue(new SdkResponse(429, "upstream limit"));
            try { await sdk.SubmitRoundAsync(Id, new RoundSubmission(RoundOutcome.Complete, 0, null)); Assert.Fail(); }
            catch (AzcadeApiException error) { Assert.That(error.HttpStatus, Is.EqualTo(429)); }
        }
        [Test] public async Task CapReachedIsTerminalAndDoesNotRetryForMoreRewards()
        {
            var transport = new Transport(); var sdk = await Started(transport);
            transport.Replies.Enqueue(new SdkResponse(429, "{\"sessionId\":\"" + Id + "\",\"error\":{\"code\":\"AZC_CAP_REACHED\"},\"azc\":{\"balance\":5,\"earnedToday\":5,\"dailyCap\":5}}"));
            var claim = new RoundSubmission(RoundOutcome.Complete, 0, null);
            Assert.That((await sdk.SubmitRoundAsync(Id, claim)).Status, Is.EqualTo(RoundStatus.CapReached));
            await sdk.SubmitRoundAsync(Id, claim); Assert.That(transport.Bodies.Count, Is.EqualTo(3));
        }
    }
}

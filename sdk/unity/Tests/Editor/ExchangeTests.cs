using System;
using System.Threading;
using System.Threading.Tasks;
using NUnit.Framework;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class ExchangeTests
    {
        private AzcadeConfig config;
        [SetUp] public void Setup()
        {
            config = ScriptableObject.CreateInstance<AzcadeConfig>();
            config.GameID = "00000000-0000-4000-8000-000000000001"; config.GameSlug = "sample-game";
        }
        [TearDown] public void Teardown() => UnityEngine.Object.DestroyImmediate(config);
        private sealed class Transport : ISdkTransport
        {
            public int Calls;
            public TaskCompletionSource<SdkResponse> Reply = new TaskCompletionSource<SdkResponse>();
            public Task<SdkResponse> PostAsync(string path, string json, string token, CancellationToken cancellationToken)
            { Calls++; return Reply.Task; }
        }
        [Test] public async Task DuplicateCodeSharesExchangeAndCannotReplay()
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport); var code = new string('a', 64);
            var first = sdk.AcceptHandoffAsync(code); var second = sdk.AcceptHandoffAsync(code);
            Assert.That(transport.Calls, Is.EqualTo(1));
            transport.Reply.SetResult(new SdkResponse(200, "{\"purpose\":\"auth\",\"wallet\":\"synthetic-wallet\",\"sgtMint\":null,\"seekerVerified\":false,\"sdkToken\":\"synthetic-token\"}"));
            Assert.That((await first).SeekerVerified, Is.False); await second;
            Assert.Throws<InvalidOperationException>(() => sdk.AcceptHandoffAsync(code));
        }
        [Test] public void UnsupportedMethodsNeverCallTransport()
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport);
            Assert.ThrowsAsync<AzcadeNotSupportedException>(async () => await sdk.LoginAsync());
            Assert.ThrowsAsync<AzcadeNotSupportedException>(async () => await sdk.PurchaseAsync("sample"));
            Assert.ThrowsAsync<AzcadeNotSupportedException>(async () => await sdk.HasOwnedAsync("sample"));
            Assert.That(transport.Calls, Is.Zero);
        }
        [Test] public void CancellationPrecedesUnsupported()
        {
            var sdk = new Azcade(config, new Transport()); var token = new CancellationToken(true);
            Assert.ThrowsAsync<TaskCanceledException>(async () => await sdk.LoginAsync(token));
        }
        [TestCase(401)]
        [TestCase(503)]
        public async Task NonJsonHttpErrorsKeepStatus(int status)
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport);
            var attempt = sdk.AcceptHandoffAsync(new string('c', 64));
            transport.Reply.SetResult(new SdkResponse(status, "upstream unavailable"));
            try { await attempt; Assert.Fail(); }
            catch (AzcadeApiException error) { Assert.That(error.HttpStatus, Is.EqualTo(status)); }
        }
        [Test] public async Task UncertainExchangeIsNotRetried()
        {
            var transport = new Transport(); var sdk = new Azcade(config, transport); var code = new string('b', 64);
            var attempt = sdk.AcceptHandoffAsync(code);
            transport.Reply.SetException(new AzcadeTransportException());
            try { await attempt; Assert.Fail(); }
            catch (AzcadeTransportException) { }
            Assert.Throws<InvalidOperationException>(() => sdk.AcceptHandoffAsync(code));
            Assert.That(transport.Calls, Is.EqualTo(1));
        }
    }
}

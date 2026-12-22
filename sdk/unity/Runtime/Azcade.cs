using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace AzcadeSdk
{
    // One client per game. All operations run on the Unity/main synchronization context.
    public sealed partial class Azcade
    {
        private readonly ISdkTransport transport;
        private readonly string gameId;
        private readonly string gameSlug;
        private readonly Dictionary<string, Task<SdkIdentity>> exchanges = new Dictionary<string, Task<SdkIdentity>>();
        private readonly HashSet<string> attemptedCodes = new HashSet<string>();
        private string bearer;
        private SdkIdentity identity;
        public Azcade(AzcadeConfig config, ISdkTransport transport = null)
        { config.Validate(); gameId = config.GameID; gameSlug = config.GameSlug; this.transport = transport ?? new UnitySdkTransport(config); }

        public Task<SdkIdentity> AcceptHandoffAsync(string code, CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!Regex.IsMatch(code ?? "", @"^[0-9a-f]{64}\z")) throw new ArgumentException("Invalid handoff code.");
            if (exchanges.TryGetValue(code, out var existing)) return ObserveAsync(existing, cancellationToken);
            if (!attemptedCodes.Add(code)) throw new InvalidOperationException("Request a fresh handoff code.");
            var operation = ExchangeAsync(code, cancellationToken);
            exchanges.Add(code, operation);
            return ObserveAsync(operation, cancellationToken);
        }
        private async Task<SdkIdentity> ObserveAsync(Task<SdkIdentity> operation, CancellationToken cancellationToken)
        {
            try
            {
                while (!operation.IsCompleted) { cancellationToken.ThrowIfCancellationRequested(); await Task.Yield(); }
                cancellationToken.ThrowIfCancellationRequested();
                return await operation;
            }
            finally
            {
                if (operation.IsCompleted)
                {
                    string key = null;
                    foreach (var item in exchanges) if (item.Value == operation) { key = item.Key; break; }
                    if (key != null) exchanges.Remove(key);
                }
            }
        }
        private async Task<SdkIdentity> ExchangeAsync(string code, CancellationToken cancellationToken)
        {
            var response = await transport.PostAsync("/v1/handoff/exchange", new JObject { ["code"] = code }.ToString(Newtonsoft.Json.Formatting.None), null, cancellationToken);
            var body = ReadResponse(response, 200);
            if (Text(body, "purpose") != "auth" || body["androidLogin"] != null)
                throw new InvalidOperationException("Unsupported handoff purpose or native login flow.");
            var wallet = Text(body, "wallet");
            var token = Text(body, "sdkToken");
            var verified = Boolean(body, "seekerVerified");
            if (body.Property("sgtMint") == null || (body["sgtMint"].Type != JTokenType.Null && body["sgtMint"].Type != JTokenType.String))
                throw new InvalidOperationException("Malformed SDK identity.");
            var mint = body["sgtMint"].Type == JTokenType.Null ? null : Text(body, "sgtMint");
            if (verified != (mint != null)) throw new InvalidOperationException("Inconsistent SDK identity.");
            cancellationToken.ThrowIfCancellationRequested();
            // Retain game binding only from the configured exchange/header, never a caller override.
            bearer = token; identity = new SdkIdentity(wallet, mint, verified);
            return identity;
        }
        public Task<SdkIdentity> LoginAsync(CancellationToken cancellationToken = default) =>
            Unsupported<SdkIdentity>("LOGIN_HANDOFF_UNAVAILABLE", cancellationToken);
        public Task<PurchaseResult> PurchaseAsync(string itemId, CancellationToken cancellationToken = default) =>
            Unsupported<PurchaseResult>("SKU_PURCHASE_UNAVAILABLE", cancellationToken);
        public Task<bool> HasOwnedAsync(string itemId, CancellationToken cancellationToken = default) =>
            Unsupported<bool>("SKU_OWNERSHIP_UNAVAILABLE", cancellationToken);
        private static Task<T> Unsupported<T>(string code, CancellationToken cancellationToken) =>
            cancellationToken.IsCancellationRequested ? Task.FromCanceled<T>(cancellationToken) : Task.FromException<T>(new AzcadeNotSupportedException(code));
        internal static JObject ReadResponse(SdkResponse response, int expected)
        {
            JObject body;
            try { body = JObject.Parse(response.Json); }
            catch (Newtonsoft.Json.JsonException)
            {
                if (response.Status != expected) throw new AzcadeApiException(response.Status, "INVALID_RESPONSE");
                throw new AzcadeTransportException();
            }
            if (response.Status != expected)
                throw new AzcadeApiException(response.Status, ErrorCode(body));
            return body;
        }
        internal static string ErrorCode(JObject body)
        {
            var code = (body["error"] as JObject)?["code"];
            return code?.Type == JTokenType.String && !string.IsNullOrWhiteSpace(code.Value<string>()) ? code.Value<string>() : "INVALID_RESPONSE";
        }
        internal static string Text(JObject body, string key)
        {
            if (body[key]?.Type != JTokenType.String || string.IsNullOrWhiteSpace(body[key].Value<string>()))
                throw new InvalidOperationException("Malformed SDK response field: " + key);
            return body[key].Value<string>();
        }
        internal static bool Boolean(JObject body, string key)
        {
            if (body[key]?.Type != JTokenType.Boolean) throw new InvalidOperationException("Malformed SDK response field: " + key);
            return body[key].Value<bool>();
        }
    }
}

using System;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine.Networking;

namespace AzcadeSdk
{
    public sealed class SdkResponse
    {
        public int Status { get; }
        public string Json { get; }
        public SdkResponse(int status, string json) { Status = status; Json = json; }
    }
    public interface ISdkTransport
    {
        Task<SdkResponse> PostAsync(string path, string json, string token, CancellationToken cancellationToken);
    }
    public interface ISdkRegistrationTransport
    {
        Task<SdkResponse> GetRegistrationAsync(string gameId, string token, CancellationToken cancellationToken);
    }
    // Construct and call on Unity's main thread; awaits retain its synchronization context.
    public sealed class UnitySdkTransport : ISdkTransport, ISdkRegistrationTransport
    {
        private readonly string baseUrl;
        private readonly string gameKey;
        public UnitySdkTransport(AzcadeConfig config)
        { config.Validate(); baseUrl = config.ApiBaseUrl.TrimEnd('/'); gameKey = config.GameSlug; }
        public Task<SdkResponse> GetRegistrationAsync(string gameId, string token, CancellationToken cancellationToken)
        {
            if (!Guid.TryParse(gameId, out _) || string.IsNullOrWhiteSpace(token)) throw new ArgumentException("Invalid registration request.");
            return SendAsync("/v1/sdk/android-registration/" + Uri.EscapeDataString(gameId), null, token, cancellationToken);
        }
        public Task<SdkResponse> PostAsync(string path, string json, string token, CancellationToken cancellationToken)
        {
            if (path != "/v1/handoff/exchange" && path != "/v1/sdk/rounds/start" && path != "/v1/sdk/rounds/submit")
                throw new ArgumentException("Unsupported SDK route.", nameof(path));
            return SendAsync(path, json, token, cancellationToken);
        }
        private async Task<SdkResponse> SendAsync(string path, string json, string token, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var bytes = json == null ? Array.Empty<byte>() : Encoding.UTF8.GetBytes(json);
            if (bytes.Length > 16384) throw new ArgumentException("Request exceeds 16384 UTF-8 bytes.");
            using (var request = new UnityWebRequest(baseUrl + path, json == null ? "GET" : "POST"))
            {
                if (json != null) request.uploadHandler = new UploadHandlerRaw(bytes);
                request.downloadHandler = new DownloadHandlerBuffer();
                request.timeout = 30;
                request.redirectLimit = 0;
                request.SetRequestHeader("Content-Type", "application/json");
                request.SetRequestHeader("X-Game-Key", gameKey);
                if (token != null) request.SetRequestHeader("Authorization", "Bearer " + token);
                var operation = request.SendWebRequest();
                while (!operation.isDone)
                {
                    if (cancellationToken.IsCancellationRequested) { request.Abort(); cancellationToken.ThrowIfCancellationRequested(); }
                    await Task.Yield();
                }
                cancellationToken.ThrowIfCancellationRequested();
                if (request.result == UnityWebRequest.Result.ConnectionError || request.result == UnityWebRequest.Result.DataProcessingError)
                    throw new AzcadeTransportException();
                return new SdkResponse((int)request.responseCode, request.downloadHandler.text);
            }
        }
    }
}

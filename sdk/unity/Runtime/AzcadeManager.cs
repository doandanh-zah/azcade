using UnityEngine;

namespace AzcadeSdk
{
    public sealed class AzcadeManager : MonoBehaviour
    {
        [SerializeField] private AzcadeConfig config;
        public static AzcadeManager Instance { get; private set; }
        public Azcade Client { get; private set; }
        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this; DontDestroyOnLoad(gameObject);
            Client = new Azcade(config != null ? config : Resources.Load<AzcadeConfig>("AzcadeConfig"));
            Client.Lifecycle.SetFocus(Application.isFocused);
        }
        private void OnApplicationPause(bool paused) { Client?.Lifecycle.SetPaused(paused); }
        private void OnApplicationFocus(bool focused) { Client?.Lifecycle.SetFocus(focused); }
        private void OnDestroy() { if (Instance == this) Instance = null; }
    }
}

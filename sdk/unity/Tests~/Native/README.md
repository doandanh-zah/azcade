# Native source verification

Run from the repository root, with the existing SSD Android SDK and JDK 17:

```sh
mkdir -p sdk/unity/Tests~/Native/build
javac -cp "$ANDROID_HOME/platforms/android-36/android.jar" -d sdk/unity/Tests~/Native/build sdk/unity/Runtime/Plugins/Android/AzcadeLogin.androidlib/src/com/azcade/sdk/*.java sdk/unity/Tests~/Native/PendingLoginTest.java
java -ea -cp sdk/unity/Tests~/Native/build com.azcade.sdk.PendingLoginTest
```

Executed successfully with Android API 36 and Temurin 17 on the worker machine. javac reports deprecated Bundle.get usages, retained to check exact runtime JSON-protocol extra types. This is Java compilation and pure pending-state assertions only. It does not execute an Activity or establish Unity import, C# compilation, EditMode, IL2CPP, actual Activity recreation/process death or Seeker acceptance.

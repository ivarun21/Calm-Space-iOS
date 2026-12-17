# --- General Android / Expo Rules ---
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-dontwarn com.facebook.react.**
-keep class com.facebook.react.** { *; }

# --- React Native Reanimated (Crucial for JSI) ---
# Reanimated uses NDK/JNI to bridge JS and C++. Obfuscating these breaks the bridge.
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.core.** { *; }

# --- React Native Skia ---
# Skia also relies heavily on JNI bindings.
-keep class com.shopify.reactnative.skia.** { *; }

# --- Networking / OkHttp ---
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**

# --- React Query / TanStack ---
# React Query is JS-only, but we keep the native timers and network listeners stable.
-keep class com.facebook.react.modules.network.** { *; }

# --- Expo Secure Store ---
# Required to ensure the encryption/decryption methods are not stripped.
-keep class expo.modules.securestore.** { *; }

# --- React Native SVG ---
-keep class com.horcrux.svg.** { *; }

# --- React Native View Shot ---
-keep class fr.greweb.reactnativeviewshot.** { *; }

# --- Optimization ---
# Strip debugging information from the native code
-dontwarn android.util.Log
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
    public static *** i(...);
}

# --- Hermes (JS engine; bytecode is already obfuscated, native bridge kept) ---
-keep class com.facebook.hermes.** { *; }
-dontwarn com.facebook.hermes.**

# --- JNI native methods (any library) ---
-keepclasseswithmembernames class * {
    native <methods>;
}

# --- Expo modules (notifications, location, audio/video, image, sharing,
#     document picker, file system, screen capture, clipboard, etc.) ---
# Expo modules are registered reflectively through generated code; keeping
# the expo.modules namespace prevents R8 from stripping/renaming them.
# App code (com.calmspace.**) is NOT kept and stays obfuscated.
-keep class expo.modules.** { *; }
-dontwarn expo.modules.**

# --- Firebase Cloud Messaging (used by expo-notifications) ---
-keep class com.google.firebase.messaging.** { *; }
-dontwarn com.google.firebase.**

# --- React Native community / native libraries in dependencies ---
-keep class com.reactnativecommunity.asyncstorage.** { *; }
-keep class com.reactnativecommunity.datetimepicker.** { *; }
-keep class com.reactnativecommunity.slider.** { *; }
-keep class com.reactnativecommunity.picker.** { *; }
-keep class com.swmansion.gesturehandler.** { *; }
-keep class com.swmansion.rnscreens.** { *; }
-keep class com.swmansion.worklets.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }
-keep class com.gantix.JailMonkey.** { *; }
-dontwarn com.swmansion.**
-dontwarn com.reactnativecommunity.**

# --- Networking / Kotlin ---
-dontwarn okhttp3.**
-dontwarn retrofit2.**
-dontwarn kotlinx.coroutines.**

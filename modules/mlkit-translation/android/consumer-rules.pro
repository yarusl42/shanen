# ML Kit creates its component registrars by reflection. Without this rule R8 removes their
# constructors, and every ML Kit call fails in release builds only.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }

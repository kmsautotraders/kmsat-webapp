# Keep Gson models & @SerializedName fields intact during release R8 minification
-keepattributes Signature
-keepattributes *Annotation*
-keep class com.kmsautotraders.app.data.** { *; }
-keepclassmembers class com.kmsautotraders.app.data.** { *; }

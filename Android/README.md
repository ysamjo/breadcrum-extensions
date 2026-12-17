# Breadcrum Android

A minimal WebView app. A normal launch shows your Breadcrum bookmarks. Shared
links are saved directly via the Breadcrum API, without leaving the visible app.
YouTube links and recognizable audio file URLs such as MP3, M4A, OGG,
OPUS, WAV or FLAC use `episode=true`; all other links use `episode=false`.

The API token is entered once in the app, validated, and stored encrypted on the
device via the Android Keystore. It is not present in the source code.

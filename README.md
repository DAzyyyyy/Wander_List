# Wander List — static web build

This branch holds only the built `expo export -p web` output for deployment
(e.g. Gitee Pages). It is not meant to be read as source — the real source
lives on `main`. Regenerate with:

```
cd ios
EXPO_PUBLIC_SUPABASE_URL=... EXPO_PUBLIC_SUPABASE_ANON_KEY=... EXPO_PUBLIC_API_BASE_URL=... EXPO_PUBLIC_AGENT_BASE_URL=... npx expo export -p web
```

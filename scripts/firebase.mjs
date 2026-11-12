// Firebase's default 10-second function discovery can be too short on a cold
// Windows startup. Keep the official CLI and its normal Ctrl+C/export behavior.
process.env.FUNCTIONS_DISCOVERY_TIMEOUT ??= '60'
await import('firebase-tools/lib/bin/firebase.js')

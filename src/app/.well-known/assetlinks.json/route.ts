export function GET() {
  const fingerprints = (process.env.TRIPNEST_ANDROID_APP_LINK_SHA256 ?? "").split(",")
    .map(fingerprint => fingerprint.trim().toUpperCase())
    .filter(fingerprint => /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint));
  return Response.json(fingerprints.length ? [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "com.tripnest.app",
      sha256_cert_fingerprints: [...new Set(fingerprints)],
    },
  }] : []);
}

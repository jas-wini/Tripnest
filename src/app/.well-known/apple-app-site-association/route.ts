export function GET() {
  const teamId = process.env.TRIPNEST_IOS_APPLE_TEAM_ID?.trim();
  if (!teamId || !/^[A-Z0-9]{10}$/.test(teamId)) {
    return new Response(null, { status: 404 });
  }
  return Response.json({
    applinks: {
      details: [{ appIDs: [`${teamId}.com.tripnest.app`], components: [{ "/": "/join/*" }] }],
    },
  });
}

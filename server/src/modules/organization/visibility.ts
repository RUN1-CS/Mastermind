import {
  can,
  canAnywhere,
  type Channel,
  type Division,
  type Grant,
} from "@mastermind/contracts";

/** What a person may see in navigation. Pure, so it can be tested without a database. */
export function visibleWorkspace(
  grants: readonly Grant[],
  divisions: Division[],
  channels: Channel[],
) {
  const manager =
    canAnywhere(grants, "division.manage") ||
    canAnywhere(grants, "channel.manage");
  const visibleDivisions = divisions.filter(
    (d) =>
      can(grants, "division.view", { divisionId: d.id }) &&
      (manager || !d.archived),
  );
  const visibleIds = new Set(visibleDivisions.map((d) => d.id));
  const visibleChannels = channels.filter((channel) => {
    if (channel.archived && !manager) return false;
    if (channel.divisionId && !visibleIds.has(channel.divisionId)) return false;
    if (channel.viewPermission) {
      return can(grants, channel.viewPermission, {
        divisionId: channel.divisionId,
        channelId: channel.id,
      });
    }
    return true;
  });
  return { divisions: visibleDivisions, channels: visibleChannels };
}

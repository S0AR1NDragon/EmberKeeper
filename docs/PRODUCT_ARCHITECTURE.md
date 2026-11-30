# EmberKeeper product architecture

## Product direction

EmberKeeper is a local-first workspace for D&D game masters. The goal is to bring campaign preparation and live session tools together instead of requiring a collection of separate services.

## Application surfaces

### EmberKeeper DM
A desktop-first application for the game master. It owns the campaign data and session host process. The DM workspace includes campaign management, maps, scenes/presentations, initiative, characters, NPCs, rules/reference data, player display controls, permissions and moderation.

### EmberKeeper Player
A separate player-facing application with desktop and mobile layouts. It connects to a DM-hosted session. It must not expose DM-only navigation, notes, hidden map objects or private character data belonging to other players.

The player interface should be designed responsively rather than shrinking the DM interface. Core destinations:
- Player display: only the current content published by the DM.
- My character: interactive character sheet, subject to the session-wide editing policy.
- Party: connected participants and only the party information published by the DM.
- Chat: public room and private conversations.

## Local-first session hosting

The first multiplayer milestone should work on a local Wi-Fi/Ethernet network without a rented internet server. The DM machine hosts the session. Players join by local discovery or by entering the host address and session code.

The network boundary must be treated as a security boundary:
- The DM host is authoritative for session state.
- Player clients request actions; the host validates permissions and game rules before applying them.
- Hidden DM information must not be sent to player clients and merely hidden in the UI.
- Reconnection should restore the latest authorized session state.
- The app remains usable locally when no players are connected.

Internet play through a relay service is a later extension, not a prerequisite for the LAN milestone.

## Visibility and permissions

The DM controls a published player display independently from the DM workspace. The DM can publish a map, scene, presentation, image, text or blank/waiting screen.

The DM can publish party information such as participant names, hit points or statuses. Visibility is explicit and configurable.

Character-sheet editing is a session-wide policy, not a per-player override. The DM chooses one policy for the whole group:
1. Full editing: players may edit all allowed fields on their own sheets.
2. Limited editing: players may edit only fields allowed by the session policy.
3. View only: players cannot edit their sheets.

The DM always retains full control. Changing the policy applies to all players. The host enforces the policy; disabling controls in the player UI is not sufficient.

## Chat

Planned chat scopes:
- Public group chat.
- Player-to-DM private chat.
- Player-to-player private chat.

The DM can review all chat messages, including private conversations. The player app must clearly disclose this before joining the session.

## Shared domain model

Before networking is added, existing campaign and character models should be audited and reused where possible. Avoid creating duplicate representations of the same entity.

The long-term shared domain includes campaigns, sessions, participants, characters, NPCs, monsters, encounters, maps, scenes, journal entries and assets. Each entity should have a stable identifier and a clear owner/source of truth.

## Delivery sequence

1. DM workspace visual redesign and UI consistency.
2. Audit existing persistence and domain models; document which features are complete, partial or missing.
3. Extract stable shared domain/services from the current desktop app.
4. Implement LAN session host, discovery, join flow and reconnect behavior.
5. Implement player client for desktop with strict visibility and permission enforcement.
6. Implement mobile player layouts and platform packaging.
7. Implement session-wide sheet editing policy and live synchronization.
8. Implement public/private chat with DM moderation visibility.
9. Add automated tests for authorization, synchronization, reconnect and data persistence.

## Current implementation status

The first DM dashboard/theme slice is in progress on branch `redesign/emberkeeper-workspace-v2`. The separate Player app, LAN networking, real-time synchronization, permission enforcement and chat are product requirements only; they are not implemented by this initial UI slice.

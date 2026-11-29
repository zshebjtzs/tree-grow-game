# Community Contribution Integration

This document tracks feature ideas and implementations selected from community forks for potential integration into the TreeGrow main repository.

## Scope

This branch is the integration workspace for evaluating, adapting, implementing, and testing selected community ideas. Each feature is scoped independently; listing a candidate does not imply that the entire source fork will be adopted.

## Integration Principles

- Evaluate feature value and compatibility with the main repository before implementation.
- Prefer adapting designs to the main repository architecture over copying code wholesale.
- Preserve applicable copyright notices, license terms, and contributor attribution when reusing code or assets.
- Add implementation details, tests, and documentation as each feature is developed.

## Candidate Source

- Repository: [241306481/tree-grow-game](https://github.com/241306481/tree-grow-game)
- Developer: [@241306481](https://github.com/241306481)
- Candidate areas: multiplayer gameplay, team-based gameplay, LAN multiplayer, multi-AI support, and player management.

## Initial Integration Work

### Independent faction control configuration

- Status: implementation in progress.
- Replace the initial PVP/PVE mode selector with independent human/AI control settings for the red and blue factions.
- Show an independent difficulty selector for each AI-controlled faction.
- Support PVP, either PVE orientation, and AI-versus-AI matches.
- Preserve the existing two-faction base deployment flow.
- Do not add player-count, battle-mode, LAN, team, or spectator configuration in this change.
- Adapt match initialization, AI turn scheduling, undo permissions, save compatibility, result presentation, and replay metadata to the new configuration model.

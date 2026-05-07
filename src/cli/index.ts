#!/usr/bin/env bun
import { runMain as cittyRunMain, defineCommand } from "citty";

import { benchCommand, estimateCommand, resumeCommand } from "./bench";
import { dashCommand } from "./dash";
import { dbCommand } from "./db";
import { diffCommand } from "./diff";
import { probeCommand } from "./probe";
import { probeAgentsCommand } from "./probe-agents-cmd";
import { profileCommand } from "./profile";
import { triangulateCommand } from "./triangulate";

export const main = defineCommand({
  meta: {
    name: "geobench",
    description:
      "GEO benchmark utility — run, resume, diff, probe, estimate, dash, and migrate",
  },
  subCommands: {
    bench: benchCommand,
    resume: resumeCommand,
    estimate: estimateCommand,
    profile: profileCommand,
    diff: diffCommand,
    probe: probeCommand,
    "probe-agents": probeAgentsCommand,
    triangulate: triangulateCommand,
    db: dbCommand,
    dash: dashCommand,
  },
});

if (import.meta.main) {
  cittyRunMain(main);
}

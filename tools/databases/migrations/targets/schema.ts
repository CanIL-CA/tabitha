// Bump with any change to a Targets project database's schema, so the plan fully rebuilds every
// project whose prior output has a different version (see ../schema_version.ts).
export const TARGETS_SCHEMA_VERSION = '1.0.0'

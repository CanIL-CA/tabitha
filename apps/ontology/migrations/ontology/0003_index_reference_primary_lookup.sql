-- The examples query joins every Exhaustive_Examples row to Reference_Primary_Lookup by id. Without
-- an index that join scans the whole lookup table once per example (3.8M rows read for 'person').
-- Adding an index is a MINOR bump.
CREATE UNIQUE INDEX idx_reference_primary_lookup_id ON Reference_Primary_Lookup (id);

UPDATE Version SET version = '4.2.0';

-- A primary's id is TBTA's, unique only within its source text (SOURCE_PRIMARY_IDS_BY_INDEX), so
-- 0003's unique index on id alone would reject the Grammar Introduction's sections. The examples
-- query joins on both columns. Replacing an index is a MINOR bump.
DROP INDEX idx_reference_primary_lookup_id;
CREATE UNIQUE INDEX idx_reference_primary_lookup_type_id ON Reference_Primary_Lookup (type, id);

UPDATE Version SET version = '4.3.0';

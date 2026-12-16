-- Where each concept is used in this source text, and in what context. TBTA reads this table too.
CREATE TABLE Exhaustive_Examples (
	concept_stem				TEXT NOT NULL,
	concept_sense				TEXT NOT NULL,
	concept_part_of_speech	TEXT NOT NULL,
	ref_id_primary				INTEGER NOT NULL,	-- the number of the book, where Sources.id_primary has its name
	ref_id_secondary			INTEGER NOT NULL,
	ref_id_tertiary			INTEGER NOT NULL,
	context_json				TEXT NOT NULL
) STRICT;

CREATE INDEX idx_exhaustive_examples_concept ON Exhaustive_Examples (concept_stem, concept_sense, concept_part_of_speech);
CREATE INDEX idx_exhaustive_examples_reference ON Exhaustive_Examples (ref_id_primary, ref_id_secondary, ref_id_tertiary);

-- The Ontology's ComplexConceptInsertionRulesVersion that the verse's examples were built with, stored
-- exactly as it is there so the two can be compared. NULL when the examples need rebuilding.
ALTER TABLE Sources ADD COLUMN examples_rules_version REAL;

UPDATE Version SET version = '1.4.0';

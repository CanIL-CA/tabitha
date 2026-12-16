-- Where each concept is used in this source text, and in what context. Same columns as the Ontology's
-- table of this name, because TBTA reads them.
CREATE TABLE Exhaustive_Examples (
	concept_stem				TEXT NOT NULL,
	concept_sense				TEXT NOT NULL,
	concept_part_of_speech	TEXT NOT NULL,
	ref_type						TEXT NOT NULL,		-- the source text, as in Sources.type
	ref_id_primary				INTEGER NOT NULL,	-- the number of the book, where Sources.id_primary has its name
	ref_id_secondary			INTEGER NOT NULL,
	ref_id_tertiary			INTEGER NOT NULL,
	context_json				TEXT NOT NULL
) STRICT;

CREATE INDEX idx_exhaustive_examples_concept ON Exhaustive_Examples (concept_stem, concept_sense, concept_part_of_speech);
CREATE INDEX idx_exhaustive_examples_reference ON Exhaustive_Examples (ref_id_primary, ref_id_secondary, ref_id_tertiary);

UPDATE Version SET version = '1.4.0';

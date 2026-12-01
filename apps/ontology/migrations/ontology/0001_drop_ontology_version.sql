-- TBTA 5.2.0 reads the Ontology's version from Version and accepts 3 <= version < 5, so the old
-- OntologyVersion table can go. Removing a table is breaking, so this is a MAJOR bump.
-- Target databases keep their own OntologyVersion table; this only touches the Ontology.
DROP TABLE OntologyVersion;

UPDATE Version SET version = '4.0.0';

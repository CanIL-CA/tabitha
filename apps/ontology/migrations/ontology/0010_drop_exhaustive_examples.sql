-- Each source text's examples are in its own Sources database now (docs/decisions/0030-sources-d1-source-of-truth.md).
-- Applied by hand at the release (#360), only once nothing reads this table: after the Ontology's
-- code that reads Sources has deployed, examples:copy has run, and the TBTA release that reads
-- Sources is out. TBTA 5.2.0 reads this table, so dropping it is a MAJOR bump: installs that only
-- accept a 4.x Ontology keep their current file, examples included.
DROP TABLE Exhaustive_Examples;

UPDATE Version SET version = '5.0.0';

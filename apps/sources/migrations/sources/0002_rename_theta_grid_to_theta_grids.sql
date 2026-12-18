-- TBTA looks for the Grammar Introduction's last section as "Theta Grids", the name of its table there.
-- The other two texts have no section by either name, so this changes nothing in their databases.
UPDATE Sources SET id_primary = 'Theta Grids' WHERE id_primary = 'Theta Grid';
UPDATE ChapterStatus SET id_primary = 'Theta Grids' WHERE id_primary = 'Theta Grid';
UPDATE Changes SET id_primary = 'Theta Grids' WHERE id_primary = 'Theta Grid';

-- A content change, so only the patch moves, and only in the database that has the section: each new
-- version is published as a new download.
UPDATE Version SET version =
	substr(version, 1, instr(version, '.') + instr(substr(version, instr(version, '.') + 1), '.'))
	|| (CAST(substr(version, instr(version, '.') + instr(substr(version, instr(version, '.') + 1), '.') + 1) AS INTEGER) + 1)
WHERE EXISTS (SELECT 1 FROM Sources WHERE id_primary = 'Theta Grids');

-- The legal pages used to tell people to write to a personal mailbox, which was public in the page
-- text, in the API response and in every scraper's copy of both. The website now has a contact form,
-- so the pages point at it instead.
--
-- Only the wording is touched, in the body and in the Spanish translation, and only where the old
-- sentence is still exactly as it was seeded: a page an editor has rewritten since is left alone,
-- and the last statement catches whatever bare address survives in an untouched sentence.
-- `migrations/0001` and `0003` keep the address — they are history and have already been applied.

UPDATE `legal_pages` SET
  `body` = replace(`body`, 'you can write to fsolism@franciscosolis.cl', 'you can reach us through the contact form at https://franciscosolis.cl/contact'),
  `translations` = replace(`translations`, 'puedes escribir a fsolism@franciscosolis.cl', 'puedes escribirnos a través del formulario de contacto en https://franciscosolis.cl/contact')
WHERE `slug` IN ('terms-of-service', 'privacy-policy');
--> statement-breakpoint
UPDATE `legal_pages` SET
  `body` = replace(`body`, 'by writing to fsolism@franciscosolis.cl', 'through the contact form at https://franciscosolis.cl/contact'),
  `translations` = replace(`translations`, 'escribiendo a fsolism@franciscosolis.cl', 'a través del formulario de contacto en https://franciscosolis.cl/contact')
WHERE `slug` = 'privacy-policy';
--> statement-breakpoint
UPDATE `legal_pages` SET
  `body` = replace(`body`, 'fsolism@franciscosolis.cl', 'https://franciscosolis.cl/contact'),
  `translations` = replace(`translations`, 'fsolism@franciscosolis.cl', 'https://franciscosolis.cl/contact')
WHERE `body` LIKE '%fsolism@franciscosolis.cl%' OR `translations` LIKE '%fsolism@franciscosolis.cl%';

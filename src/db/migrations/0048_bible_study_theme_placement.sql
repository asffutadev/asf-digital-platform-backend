INSERT INTO "media_placements" ("key", "label", "description")
VALUES (
  'public.bible-study.theme',
  'Bible Study theme image',
  'Theme image managed by Publicity in the Media Vault'
)
ON CONFLICT ("key") DO NOTHING;

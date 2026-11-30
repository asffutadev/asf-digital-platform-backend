INSERT INTO "website_sections" (
	"config_id",
	"section_key",
	"type",
	"title",
	"is_core",
	"order"
)
SELECT
	config."id",
	seed."section_key",
	seed."type",
	seed."title",
	seed."is_core",
	seed."order"
FROM "website_configurations" AS config
CROSS JOIN (
	VALUES
		('sec-hero', 'hero', 'Hero Welcome', true, 1),
		('sec-about', 'about', 'About Fellowship', true, 2),
		('sec-schedule', 'schedule', 'Schedule', true, 3),
		('sec-life', 'life', 'Life at ASF', true, 4),
		('sec-visit', 'visit', 'Visit & Details', true, 5),
		('sec-cta', 'cta', 'Call to Action', true, 6)
) AS seed("section_key", "type", "title", "is_core", "order")
WHERE config."copy" = '{}'::jsonb
	AND NOT EXISTS (
		SELECT 1
		FROM "website_sections" AS existing
		WHERE existing."config_id" = config."id"
	);
--> statement-breakpoint
UPDATE "website_configurations"
SET
	"copy" = $json$
	{
		"mission": "",
		"vision": "",
		"values": [],
		"hero": {
			"headline": "Faith. Friends. FUTA.",
			"supportingText": "A community of students at the Federal University of Technology, Akure.",
			"primaryCtaText": "Come Along",
			"secondaryCtaText": "See This Week"
		},
		"about": {
			"headline": "About ASF",
			"description": "The Anglican Students' Fellowship at FUTA.",
			"worshipTitle": "Worship",
			"worshipDesc": "",
			"learnTitle": "Learn",
			"learnDesc": "",
			"prayTitle": "Pray",
			"prayDesc": "",
			"lifeTitle": "Life",
			"lifeDesc": ""
		},
		"life": {
			"heading": "Life at ASF",
			"supportingCopy": "",
			"lifeAtAsfHeading": "",
			"lifeAtAsfSubheading": ""
		},
		"visit": {
			"headline": "Visit Us",
			"subheading": "",
			"introText": "",
			"step1Title": "",
			"step1Desc": "",
			"step2Title": "",
			"step2Desc": "",
			"step3Title": "",
			"step3Desc": "",
			"visitHeadline": "",
			"visitSubheading": "",
			"locationName": "FUTA",
			"mainGatheringName": "Sunday Service",
			"serviceTime": "8:00 AM",
			"serviceVenue": "ASF Glory Tabernacle, Off Illoyin Street, FUTA Southgate, Akure, Ondo State, Nigeria",
			"directionsCtaText": "Get Directions"
		},
		"cta": {
			"heading": "Join Us",
			"text": "",
			"ctaButtonText": "Come Along"
		}
	}
	$json$::jsonb,
	"published_at" = CASE
		WHEN "status" = 'published' THEN COALESCE("published_at", now())
		ELSE "published_at"
	END,
	"updated_at" = now()
WHERE "copy" = '{}'::jsonb;

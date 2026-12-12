CREATE TABLE "verse_highlight_exclusions" (
	"highlight_id" uuid NOT NULL,
	"resource_id" text NOT NULL,
	CONSTRAINT "verse_highlight_exclusions_highlight_id_resource_id_pk" PRIMARY KEY("highlight_id","resource_id")
);
--> statement-breakpoint
ALTER TABLE "verse_highlight_exclusions" ADD CONSTRAINT "verse_highlight_exclusions_highlight_id_verse_highlights_id_fk" FOREIGN KEY ("highlight_id") REFERENCES "public"."verse_highlights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verse_highlight_exclusions" ADD CONSTRAINT "verse_highlight_exclusions_resource_id_resources_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."resources"("id") ON DELETE cascade ON UPDATE no action;
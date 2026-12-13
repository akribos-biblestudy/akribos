CREATE TABLE "reading_plan_libraries" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL,
	"library" jsonb NOT NULL,
	"offsets" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reading_plan_libraries" ADD CONSTRAINT "reading_plan_libraries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
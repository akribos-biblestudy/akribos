CREATE TABLE "blog_posts" (
	"document_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"excerpt" text NOT NULL,
	"body_html" text NOT NULL,
	"plain_text" text NOT NULL,
	"tags" text[] NOT NULL,
	"first_published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "personal_blogs" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"operator" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "personal_blogs_slug_unique" UNIQUE("slug"),
	CONSTRAINT "personal_blogs_status_check" CHECK ("personal_blogs"."status" in ('pending','approved','suspended'))
);
--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_document_id_document_publications_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."document_publications"("document_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_user_id_personal_blogs_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."personal_blogs"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_document_id_user_id_documents_id_user_id_fk" FOREIGN KEY ("document_id","user_id") REFERENCES "public"."documents"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_blogs" ADD CONSTRAINT "personal_blogs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "blog_posts_owner_slug_idx" ON "blog_posts" USING btree ("user_id","slug");--> statement-breakpoint
CREATE INDEX "blog_posts_archive_idx" ON "blog_posts" USING btree ("user_id","first_published_at");
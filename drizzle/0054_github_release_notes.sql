ALTER TABLE "news_posts" ADD COLUMN "release_key" text;--> statement-breakpoint
ALTER TABLE "news_posts" ADD COLUMN "release_repo" text;--> statement-breakpoint
ALTER TABLE "news_posts" ADD COLUMN "release_tag" text;--> statement-breakpoint
ALTER TABLE "news_posts" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_release_key_unique" UNIQUE("release_key");
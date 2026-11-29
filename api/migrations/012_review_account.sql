-- Google Play app review (29 Nov): a sample doctor account, `playreview`, for the reviewers.
-- A reviewer account sees only patients whose doctor is a reviewer, and the clinic's doctors never
-- see those patients, so a review never touches the doctors' test data.
ALTER TABLE users ADD COLUMN is_reviewer boolean NOT NULL DEFAULT false;

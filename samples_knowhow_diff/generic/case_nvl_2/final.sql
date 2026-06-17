SELECT user_id, COALESCE(score, 0) AS score FROM scores;

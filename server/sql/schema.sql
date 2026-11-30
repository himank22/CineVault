CREATE DATABASE IF NOT EXISTS cinevault
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE cinevault;

CREATE TABLE IF NOT EXISTS admins (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS genres (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS movies (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    genre_id INT,
    release_year INT,
    poster_url TEXT,
    video_path VARCHAR(1000) NOT NULL,
    video_mime VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_movies_genre FOREIGN KEY (genre_id)
      REFERENCES genres(id) ON DELETE SET NULL
);

INSERT IGNORE INTO genres (name) VALUES
('Action'), ('Adventure'), ('Comedy'), ('Crime'), ('Drama'),
('Fantasy'), ('Horror'), ('Romance'), ('Sci-Fi'), ('Thriller');

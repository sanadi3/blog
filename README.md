# Blog Application with Image Upload

A Node.js Express blog application with Cloudinary image upload integration, containerized with Docker.

## Features

- User authentication (login/register)
- Create, edit, and delete blog posts
- Image upload for blog posts using Cloudinary
- Responsive web interface
- SQLite database
- Docker containerization

## Setup Instructions

### 1. Cloudinary Setup

1. Sign up for a free account at [Cloudinary](https://cloudinary.com/)
2. Go to your Cloudinary dashboard
3. Copy your Cloud Name, API Key, and API Secret

### 2. Environment Variables

Create a `.env` file in the project root with the following variables:

```env
JWTSECRET=your-super-secret-jwt-key-change-this-in-production
CLOUDINARY_CLOUD_NAME=your-cloudinary-cloud-name
CLOUDINARY_API_KEY=your-cloudinary-api-key
CLOUDINARY_API_SECRET=your-cloudinary-api-secret
```

**Security Note**: The `.env` file is automatically ignored by Git to protect your secrets. Never commit API keys to version control!

### 3. Docker Setup

Build and run the application:

```bash
# Build the Docker image
docker-compose build

# Start the application
docker-compose up -d

# Check if it's running
curl http://localhost:3000
```

### 4. Usage

1. Open your browser and go to `http://localhost:3000`
2. Register a new account
3. Create a new post with an optional featured image
4. Images will be automatically uploaded to Cloudinary and optimized

## API Endpoints

- `GET /` - Homepage (shows login form if not authenticated, dashboard if authenticated)
- `GET /login` - Login page
- `POST /login` - Login endpoint
- `POST /register` - Registration endpoint
- `GET /create-post` - Create post form
- `POST /create-post` - Create post endpoint (supports image upload)
- `GET /edit-post/:id` - Edit post form
- `POST /edit-post/:id` - Edit post endpoint (supports image upload)
- `POST /delete-post/:id` - Delete post endpoint
- `GET /post/:id` - View single post

## Image Upload Features

- Supports JPG, JPEG, PNG, GIF, and WebP formats
- 5MB file size limit
- Automatic image optimization (resized to max 800x600)
- Images stored in Cloudinary with organized folder structure
- Automatic cleanup of old images when posts are updated or deleted

## Database Schema

### Users Table
- `id` - Primary key
- `username` - Unique username
- `password` - Hashed password

### Posts Table
- `id` - Primary key
- `createdDate` - Creation timestamp
- `title` - Post title
- `body` - Post content
- `authorid` - Foreign key to users table
- `image_url` - Cloudinary image URL
- `image_public_id` - Cloudinary public ID for image management

## Development

To run in development mode:

```bash
# Install dependencies
npm install

# Start with nodemon
npm run dev
```

## Docker Commands

```bash
# View logs
docker-compose logs app

# Stop the application
docker-compose down

# Rebuild and restart
docker-compose down && docker-compose build && docker-compose up -d
```

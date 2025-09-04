require("dotenv").config()
const jwt = require("jsonwebtoken")
const sanitizeHTML = require("sanitize-html")
const express = require("express")
const bcrypt = require("bcrypt")
const cookieParser = require('cookie-parser')
const db = require("better-sqlite3") ("ourApp.db")
const marked = require("marked")
const multer = require("multer")
const cloudinary = require("cloudinary").v2
db.pragma("journal_mode = WAL")

// ========================================
// CLOUDINARY CONFIGURATION
// ========================================
// Cloudinary is a cloud-based image and video management service
// It provides image storage, optimization, and transformation capabilities
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,  // Your Cloudinary account identifier
    api_key: process.env.CLOUDINARY_API_KEY,        // Public API key for authentication
    api_secret: process.env.CLOUDINARY_API_SECRET   // Private API secret for authentication
})
// These credentials are found in your Cloudinary dashboard
// They allow your app to communicate with Cloudinary's servers

// ========================================
// MULTER CONFIGURATION (File Upload Middleware)
// ========================================
// Multer is middleware for handling multipart/form-data (file uploads)
// We use memoryStorage() to store files in RAM temporarily before uploading to Cloudinary
const storage = multer.memoryStorage()

const upload = multer({ 
    storage: storage,  // Store files in memory (not on disk)
    limits: {
        fileSize: 5 * 1024 * 1024 // 5MB limit (5 * 1024 * 1024 bytes)
    },
    fileFilter: (req, file, cb) => {
        // This function runs for each uploaded file
        // file.mimetype contains the file type (e.g., "image/jpeg", "image/png")
        if (file.mimetype.startsWith('image/')) {
            cb(null, true)  // Accept the file
        } else {
            cb(new Error('Only image files are allowed!'), false)  // Reject the file
        }
    }
})
// After this middleware runs, req.file will contain the uploaded file data
// req.file.buffer contains the actual file data as a Buffer object

// ========================================
// CLOUDINARY UPLOAD HELPER FUNCTION
// ========================================
// This function takes a file buffer (from multer) and uploads it to Cloudinary
const uploadToCloudinary = (buffer) => {
    // Return a Promise so we can use async/await in our routes
    return new Promise((resolve, reject) => {
        // cloudinary.uploader.upload_stream() creates a writable stream
        // This is more efficient than loading the entire file into memory
        cloudinary.uploader.upload_stream(
            {
                // Upload options:
                folder: "blog-images",  // Organize images in a folder called "blog-images"
                transformation: [{ 
                    width: 800, 
                    height: 600, 
                    crop: "limit"  // Resize but maintain aspect ratio, don't crop
                }]
            },
            // Callback function that runs when upload is complete
            (error, result) => {
                if (error) {
                    reject(error)  // Upload failed
                } else {
                    resolve(result)  // Upload successful, return the result
                }
            }
        ).end(buffer)  // Send the file buffer to the upload stream
    })
}
// The result object contains:
// - result.secure_url: The public URL to access the image
// - result.public_id: Unique identifier for the image (used for deletion)
// - result.width, result.height: Actual dimensions after transformation


// database setup here. db transaction to run multiple databases
const createTables = db.transaction(() => {
    db.prepare(`
        CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username STRING NOT NULL UNIQUE,
        password STRING NOT NULL
        )
        `).run()

    db.prepare(`
        CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        createdDate TEXT,
        title STRING NOT NULL,
        body TEXT NOT NULL,
        authorid INTEGER,
        image_url TEXT,           -- Stores the Cloudinary URL (e.g., "https://res.cloudinary.com/...")
        image_public_id TEXT,     -- Stores Cloudinary's public_id for image management/deletion
        FOREIGN KEY (authorid) REFERENCES users (id) 
        )
    `).run()
    // image_url: The public URL where the image can be accessed
    // image_public_id: Cloudinary's unique identifier for the image
    // We need both because:
    // - image_url is used to display the image in HTML
    // - image_public_id is used to delete/update the image in Cloudinary    
})

createTables()



// database setup end
const app = express() // instance of express

app.set("view engine", "ejs")
app.use(express.urlencoded({ extended: false })) // can request user typed in values
app.use(express.static("public"))
app.use(cookieParser())

app.use(function (req, res, next) { // middleware
    // make markdown available
    res.locals.filterUserHTML = function(content) {
        return sanitizeHTML(marked.parse(content), {
            allowedTags: ["p", "br", "ul", "li", "ol", "strong", "bold", "i", "em", "h1", "h2", "h2", "h3"],
            allowedAttributes: {}
        })
    }
    res.locals.errors = []

    // try to decode incoming cookie and request
    try {
        const decoded = jwt.verify(req.cookies.ourSimpleApp, process.env.JWTSECRET)
        req.user = decoded
    } catch(err) {
        req.user = false
    }

    res.locals.user = req.user
    console.log(req.user)


    next() // call next to continue with request
})

app.get("/", (req, res) => { // get access to request and response 
    if (req.user) {
        const postsStatement = db.prepare("SELECT * FROM posts WHERE authorid = ? ORDER BY createdDate DESC")
        const posts = postsStatement.all(req.user.userid)
        return res.render("dashboard", {posts})
    }
    
    res.render("homepage")
}) // set up route

app.get("/logout", (req, res) => {
    res.clearCookie("ourSimpleApp")
    res.redirect("/")
})

app.get("/login", (req, res) => {
    res.render("login")
})

app.post("/login", (req, res) => {
    let errors = [] // array

    if (typeof req.body.username !== "string") req.body.username =""
    if (typeof req.body.password !== "string") req.body.password =""

    if (req.body.username.trim() == "") errors = ["Invalid username / password"]
    if (req.body.password == "") errors = ["Invalid username / password"]

    if(errors.length) {
        return res.render("login", {errors})
    }

    const userInQuestionStatement = db.prepare("SELECT * FROM users WHERE USERNAME = ?")
    const userInQuestion = userInQuestionStatement.get(req.body.username)

    if (!userInQuestion) {
        errors = ["Invalid username / password"]
        return res.render("login", {errors})
    }

    const matchOrNot = bcrypt.compareSync(req.body.password, userInQuestion.password)
    if (!matchOrNot) {
        errors = ["Invalid username / password"]
        return res.render("login", {errors})
    }

    const ourTokenValue = jwt.sign(
        {exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24, skyColor: "blue", userid: userInQuestion.id, username: userInQuestion.username}, 
        process.env.JWTSECRET)

    res.cookie("ourSimpleApp", ourTokenValue, {
        httpOnly: true, // cookie cannot be accessed with js, only server
        //secure: true, // cookie is not sent over http only https
        sameSite: "strict", // provent cross-site requests
        maxAge: 1000 * 60 * 60 * 24
    })

    res.redirect("/")

})

app.post("/register", (req, res) => {
    const errors = [] // array

    if (typeof req.body.username !== "string") req.body.username =""
    if (typeof req.body.password !== "string") req.body.password =""
    
    req.body.username = req.body.username.trim()

    if (!req.body.username) errors.push("You must provide a username.")
    if (req.body.username && req.body.username.length < 3) errors.push("Username must be at least 3 characters.")
    if (req.body.username && req.body.username.length > 10) errors.push("Username must be less than 10 characters.")
    if (req.body.username && !req.body.username.match(/^[a-zA-Z0-9]+$/)) errors.push("Username can only contain letters and numbers.")

    // check if username exists already    
    const usernameStatement = db.prepare("SELECT * FROM users WHERE username = ?")
    const usernameCheck = usernameStatement.get(req.body.username)

    if (usernameCheck) errors.push("That username is already taken")
        
    if(!req.body.password) errors.push("You must provide a password.")
    if (req.body.password && req.body.password.length < 12) errors.push("Password must be at least 12 characters.")         
    if (req.body.password && req.body.password.length > 70) errors.push("Password must not be more than 70 characters")
    
    if (errors.length) {
        return res.render("homepage", { errors }) // access errors in ejs
    } 
    
    // save the new user into a database
    const salt = bcrypt.genSaltSync(10)
    req.body.password = bcrypt.hashSync(req.body.password, salt)

    const ourStatement = db.prepare("INSERT INTO users (username, password) VALUES (?, ?)")
    const result = ourStatement.run(req.body.username, req.body.password)

    const lookupStatement = db.prepare("SELECT * FROM users WHERE ROWID = ?")
    const ourUser = lookupStatement.get(result.lastInsertRowid)

    // log the user in by giving them a cookie
    const ourTokenValue = jwt.sign(
        {exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24, skyColor: "blue", userid: ourUser.id, username: ourUser.username}, 
        process.env.JWTSECRET)

    res.cookie("ourSimpleApp", ourTokenValue, {
        httpOnly: true, // cookie cannot be accessed with js, only server
        //secure: true, // cookie is not sent over http only https
        sameSite: "strict", // provent cross-site requests
        maxAge: 1000 * 60 * 60 * 24
    })

    res.redirect("/")
})

function mustBeLoggedIn(req, res, next) {
    if (req.user) {
        return next()
    }
    return res.redirect("/")
}

app.get("/create-post", mustBeLoggedIn, (req, res) => {
    res.render("create-post")
})

function sharedPostValidation(req) {
    const errors = []

    if (typeof req.body.body !== "string") req.body.title = ""
    if (typeof req.body.body !== "string") req.body.body = ""

    // trimm - sanitize or strip html
    req.body.title = sanitizeHTML(req.body.title.trim(), {allowedTags: [], allowedAttributes: {}})
    req.body.body = sanitizeHTML(req.body.body.trim(), {allowedTags: [], allowedAttributes: {}})

    if(!req.body.title) errors.push("you must provide a title")
    if (!req.body.body) errors.push("you must have content")    
    return errors
}



app.get("/edit-post/:id", mustBeLoggedIn, (req, res) => {
    // try to look up the post
    const statement = db.prepare("SELECT * FROM posts WHERE id = ?")
    const post = statement.get(req.params.id)

    // check if the post exists
    if (!post) {
        return res.redirect("/")
    }
    // if not the author redirect
    if (post.authorid !== req.user.userid) {
        return res.redirect("/")
    }


    //otherwise render the template
    res.render("edit-post", {post})
})

// ========================================
// EDIT POST ROUTE WITH IMAGE UPDATE
// ========================================
app.post("/edit-post/:id", mustBeLoggedIn, upload.single('image'), async (req, res) => {
    // Get the existing post from database
    const statement = db.prepare("SELECT * FROM posts WHERE id = ?")
    const post = statement.get(req.params.id)

    // Security checks
    if (!post) {
        return res.redirect("/")  // Post doesn't exist
    }
    if (post.authorid !== req.user.userid) {
        return res.redirect("/")  // User doesn't own this post
    }

    // Validate the updated post data
    const errors = sharedPostValidation(req)
    if (errors.length) {
        return res.render("edit-post", {errors, post})
    }

    // ========================================
    // IMAGE UPDATE LOGIC
    // ========================================
    // Start with existing image data (in case no new image is uploaded)
    // Handle cases where image columns might not exist in older posts
    let imageUrl = post.image_url || null
    let imagePublicId = post.image_public_id || null

    if (req.file) {
        // User uploaded a new image
        try {
            // Step 1: Delete the old image from Cloudinary (if it exists)
            if (post.image_public_id) {
                await cloudinary.uploader.destroy(post.image_public_id)
                console.log('Old image deleted from Cloudinary:', post.image_public_id)
            }
            
            // Step 2: Upload the new image to Cloudinary
            const result = await uploadToCloudinary(req.file.buffer)
            imageUrl = result.secure_url
            imagePublicId = result.public_id
            console.log('New image uploaded to Cloudinary:', imageUrl)
            
        } catch (error) {
            console.error('Error updating image:', error)
            return res.render("edit-post", {errors: ["Failed to update image. Please try again."], post})
        }
    }
    // If no new image uploaded, keep the existing image data unchanged

    // ========================================
    // UPDATE POST IN DATABASE
    // ========================================
    // Only update image fields if they exist in the database
    const updateStatement = db.prepare("UPDATE posts SET title = ?, body = ? WHERE id = ?")
    updateStatement.run(
        req.body.title,      // Updated title
        req.body.body,       // Updated content
        req.params.id        // Post ID to update
    )
    
    // If image columns exist, update them separately
    try {
        const imageUpdateStatement = db.prepare("UPDATE posts SET image_url = ?, image_public_id = ? WHERE id = ?")
        imageUpdateStatement.run(imageUrl, imagePublicId, req.params.id)
    } catch (error) {
        // Image columns don't exist, that's okay
        console.log('Image columns not available, skipping image update')
    }

    res.redirect(`/post/${req.params.id}`)
})

// ========================================
// DELETE POST ROUTE WITH IMAGE CLEANUP
// ========================================
app.post("/delete-post/:id", mustBeLoggedIn, (req, res) => {
    // Get the post from database
    const statement = db.prepare("SELECT * FROM posts WHERE id = ?")
    const post = statement.get(req.params.id)

    // Security checks
    if (!post) {
        return res.redirect("/")  // Post doesn't exist
    }
    if (post.authorid !== req.user.userid) {
        return res.redirect("/")  // User doesn't own this post
    }

    // ========================================
    // CLEANUP IMAGE FROM CLOUDINARY
    // ========================================
    if (post.image_public_id && post.image_public_id !== null) {
        // Delete the image from Cloudinary using the public_id
        // This is important to avoid accumulating unused images in your Cloudinary account
        cloudinary.uploader.destroy(post.image_public_id, (error, result) => {
            if (error) {
                console.log('Error deleting image from Cloudinary:', error)
                // Note: We don't stop the post deletion if image deletion fails
                // The post will still be deleted from our database
            } else {
                console.log('Image successfully deleted from Cloudinary:', post.image_public_id)
            }
        })
    }

    // ========================================
    // DELETE POST FROM DATABASE
    // ========================================
    const deleteStatement = db.prepare("DELETE FROM posts WHERE id = ?")
    deleteStatement.run(req.params.id)

    // Redirect back to dashboard
    res.redirect("/")
})

app.get("/post/:id", (req, res) =>{

    // joining the two tables
    const statement = db.prepare("SELECT posts.*, users.username FROM posts INNER JOIN users ON posts.authorid = users.id WHERE posts.id = ?")
    const post = statement.get(req.params.id)

    if (!post) {
        return res.redirect("/")
    }

    const isAuthor = post.authorid === req.user.userid

    res.render("single-post", {post, isAuthor})
})

// ========================================
// CREATE POST ROUTE WITH IMAGE UPLOAD
// ========================================
app.post("/create-post", mustBeLoggedIn, upload.single('image'), async (req, res) => {
    // Middleware chain:
    // 1. mustBeLoggedIn - ensures user is authenticated
    // 2. upload.single('image') - handles file upload, stores in req.file
    // 3. async function - allows us to use await for Cloudinary upload

    // Validate the post data (title and body)
    const errors = sharedPostValidation(req)
    if (errors.length) {
        return res.render("create-post", {errors})
    }

    // Initialize image variables (will be null if no image uploaded)
    let imageUrl = null
    let imagePublicId = null

    // ========================================
    // IMAGE UPLOAD TO CLOUDINARY
    // ========================================
    if (req.file) {
        // req.file exists only if user uploaded an image
        // req.file.buffer contains the actual image data
        try {
            // Upload the image buffer to Cloudinary
            const result = await uploadToCloudinary(req.file.buffer)
            
            // Extract the important data from Cloudinary's response
            imageUrl = result.secure_url      // Public URL to display the image
            imagePublicId = result.public_id  // ID to manage/delete the image later
            
            console.log('Image uploaded successfully:', imageUrl)
        } catch (error) {
            // If upload fails, show error to user
            console.error('Error uploading to Cloudinary:', error)
            return res.render("create-post", {errors: ["Failed to upload image. Please try again."]})
        }
    }

    // ========================================
    // SAVE POST TO DATABASE
    // ========================================
    // Insert the post with image data into the database
    const ourStatement = db.prepare("INSERT INTO posts (title, body, authorid, createdDate, image_url, image_public_id) VALUES (?, ?, ?, ?, ?, ?)")
    const result = ourStatement.run(
        req.body.title,                    // Post title from form
        req.body.body,                     // Post content from form
        req.user.userid,                   // Author ID from authenticated user
        new Date().toISOString(),          // Current timestamp
        imageUrl,                          // Cloudinary URL (or null)
        imagePublicId                      // Cloudinary public_id (or null)
    ) 

    // Get the newly created post to redirect to it
    const getPostStatement = db.prepare("SELECT * FROM posts WHERE ROWID = ?")
    const realPost = getPostStatement.get(result.lastInsertRowid)

    // Redirect to the new post page
    res.redirect(`/post/${realPost.id}`)
})



app.listen(3000)
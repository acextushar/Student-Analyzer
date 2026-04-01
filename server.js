const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const app = express();
app.use(cors());
app.use(express.json());

// --- 1. DATABASE CONNECTION ---
mongoose.connect('mongodb://127.0.0.1:27017/student_analyzer')
    .then(() => {
        console.log('Connected to MongoDB successfully');
        seedAdminUser();
        seedSettings();
    })
    .catch(err => console.error('MongoDB connection error:', err));

// --- 2. SCHEMAS & MODELS ---
const userSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['admin', 'student'], required: true },
    name: { type: String, required: true },
    rollNo: { type: String, unique: true, sparse: true },
    department: { type: String, default: 'CSE' },
    year: { type: Number, default: 1 },
    marks: [{ subject: String, score: { type: Number, default: 0 } }]
});
const User = mongoose.model('User', userSchema);

const settingsSchema = new mongoose.Schema({
    type: { type: String, default: 'global' },
    subjects: { type: [String], default: ['Web Dev', 'DBMS', 'OS', 'Math'] },
    grading: { type: Object, default: { 'O': 90, 'A+': 80, 'A': 70, 'B': 60, 'C': 50 } }
});
const Settings = mongoose.model('Settings', settingsSchema);

// --- SEEDERS ---
async function seedAdminUser() {
    const exists = await User.findOne({ role: 'admin' });
    if (!exists) {
        await User.create({ username: 'admin', password: 'admin123', role: 'admin', name: 'System Admin' });
        console.log('Default Admin Account inititalized.');
    }
}

async function seedSettings() {
    const exists = await Settings.findOne({ type: 'global' });
    if (!exists) await Settings.create({});
}

// --- 3. API ROUTES ---

app.post('/api/login', async (req, res) => {
    try {
        const user = await User.findOne({ username: req.body.username, password: req.body.password, role: req.body.role });
        if (user) res.json({ success: true, user });
        else res.status(401).json({ success: false, message: 'Invalid credentials' });
    } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
});

app.get('/api/students', async (req, res) => {
    try {
        const { search, dept, year } = req.query;
        let query = { role: 'student' };
        if (search) query.$or = [{ name: new RegExp(search, 'i') }, { rollNo: new RegExp(search, 'i') }];
        if (dept) query.department = dept;
        if (year) query.year = parseInt(year);
        const students = await User.find(query);
        res.json({ success: true, students });
    } catch (err) { res.status(500).json({ success: false }); }
});

app.post('/api/students', async (req, res) => {
    try {
        const settings = await Settings.findOne({ type: 'global' });
        const defaultMarks = settings ? settings.subjects.map(sub => ({ subject: sub, score: 0 })) : [];
        const newStudent = new User({ ...req.body, role: 'student', marks: defaultMarks });
        await newStudent.save();
        res.json({ success: true });
    } catch (err) { res.status(400).json({ success: false, message: 'Roll No or Username already exists' }); }
});

app.delete('/api/students/:rollNo', async (req, res) => {
    try {
        await User.deleteOne({ rollNo: req.params.rollNo });
        res.json({ success: true });
    } catch (err) { res.status(500).json({ success: false }); }
});

// Update specific subject marks for a student
app.put('/api/marks', async (req, res) => {
    try {
        const { rollNo, subject, score } = req.body;
        const cleanRollNo = rollNo.trim();
        const result = await User.updateOne(
            { rollNo: cleanRollNo, "marks.subject": subject },
            { $set: { "marks.$.score": score } }
        );
        if (result.matchedCount === 0) return res.status(404).json({ success: false, message: `Student '${cleanRollNo}' not found.` });
        res.json({ success: true });
    } catch (err) { 
        res.status(500).json({ success: false, message: err.message }); 
    }
});

// --- SETTINGS ROUTES ---
app.get('/api/settings', async (req, res) => {
    try {
        const settings = await Settings.findOne({ type: 'global' });
        res.json({ success: true, settings });
    } catch (err) { res.status(500).json({ success: false }); }
});

// Update global settings and synchronize student mark schemas
app.put('/api/settings', async (req, res) => {
    try {
        const oldSettings = await Settings.findOne({ type: 'global' });
        const oldSubs = oldSettings ? oldSettings.subjects : [];
        const newSubs = req.body.subjects || [];

        const addedSubs = newSubs.filter(s => !oldSubs.includes(s));
        const removedSubs = oldSubs.filter(s => !newSubs.includes(s));

        // Update global settings
        await Settings.updateOne({ type: 'global' }, { $set: req.body }, { upsert: true });

        // Append new subjects to existing student records
        if (addedSubs.length > 0) {
            const newMarks = addedSubs.map(sub => ({ subject: sub, score: 0 }));
            await User.updateMany({ role: 'student' }, { $push: { marks: { $each: newMarks } } });
        }

        // DELETE removed subjects from all students
        if (removedSubs.length > 0) {
            await User.updateMany({ role: 'student' }, { $pull: { marks: { subject: { $in: removedSubs } } } });
        }

        res.json({ success: true });
    } catch (err) { res.status(500).json({ success: false }); }
});

app.listen(5000, () => console.log(` Server running on port 5000`));

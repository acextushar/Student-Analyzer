const API = 'http://localhost:5000/api';
let systemSettings = { subjects: [], grading: { 'O': 90, 'A+': 80, 'A': 70, 'B': 60, 'C': 50 } };
let currentUser = null;
let allStudents = [];
let chartInstance = null;
let distChartInstance = null;

// --- AUTHENTICATION & INIT ---
document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const role = document.getElementById('role-select').value;
    const user = document.getElementById('username').value;
    const pass = document.getElementById('password').value;

    try {
        const res = await fetch(`${API}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: user, password: pass, role: role })
        });
        const data = await res.json();

        if (data.success) {
            currentUser = data.user;
            initDashboard();
        } else {
            showError(data.message);
        }
    } catch (err) { showError("Cannot connect to server."); }
});

function showError(msg) {
    const el = document.getElementById('login-error');
    el.textContent = msg;
    setTimeout(() => el.textContent = "", 3000);
}

function logout() {
    currentUser = null;
    document.getElementById('dashboard-view').style.display = 'none';
    document.getElementById('login-view').style.display = 'flex';
    document.getElementById('login-form').reset();
}

async function initDashboard() {
    await fetchSettings(); // Load global settings before dashboard init
    document.getElementById('login-view').style.display = 'none';
    document.getElementById('dashboard-view').style.display = 'flex';
    document.getElementById('display-name').textContent = currentUser.name;
    document.getElementById('display-role').textContent = currentUser.role;

    if (currentUser.role === 'admin') {
        document.getElementById('admin-nav').style.display = 'block';
        document.getElementById('student-nav').style.display = 'none';
        switchTab('overview', document.querySelector('#admin-nav .nav-item'));
    } else {
        document.getElementById('admin-nav').style.display = 'none';
        document.getElementById('student-nav').style.display = 'block';
        switchTab('student-home', document.querySelector('#student-nav .nav-item'));
        loadStudentView();
    }
}

function switchTab(tabId, element) {
    document.querySelectorAll('.content-section').forEach(s => s.style.display = 'none');
    document.querySelectorAll('.nav-item').forEach(l => l.classList.remove('active'));
    
    document.getElementById(tabId).style.display = 'block';
    if(element) element.classList.add('active');

    if (tabId === 'overview') loadOverview();
    if (tabId === 'students') loadStudentsTable();
    if (tabId === 'analytics') loadAnalytics();
    if (tabId === 'marks') loadMarksTable(); 
    if (tabId === 'reports') loadReportsTab(); 
    if (tabId === 'settings') renderSettingsPage();
}

// --- STUDENT SPECIFIC VIEW ---
function loadStudentView() {
    let html = '', total = 0;
    const marksArray = currentUser.marks || [];
    marksArray.forEach(m => {
        html += `<tr><td>${m.subject}</td><td>${m.score}</td></tr>`;
        total += m.score;
    });
    const avg = marksArray.length ? (total / marksArray.length) : 0;
    const passMark = systemSettings.grading['C'] || 50;

    document.getElementById('student-marks-body').innerHTML = html;
    document.getElementById('st-avg').textContent = avg.toFixed(1) + "%";
    document.getElementById('st-status').textContent = avg >= passMark ? "PASS" : "FAIL";
    document.getElementById('st-status').style.color = avg >= passMark ? "#10b981" : "#ef4444";
}

// --- CORE ADMIN FUNCTIONS ---
async function fetchStudents() {
    const search = document.getElementById('filter-search')?.value || '';
    const dept = document.getElementById('filter-dept')?.value || '';
    const year = document.getElementById('filter-year')?.value || '';
    
    const query = new URLSearchParams({ search, dept, year }).toString();
    const res = await fetch(`${API}/students?${query}`);
    const data = await res.json();
    allStudents = data.success ? data.students : [];
    return allStudents;
}

async function loadOverview() {
    const students = await fetchStudents();
    document.getElementById('ov-total').textContent = students.length;
    let grandTotal = 0, count = 0, topAvg = 0, topName = "-";
    students.forEach(s => {
        const marksArray = s.marks || [];
        let total = marksArray.reduce((a, b) => a + b.score, 0);
        let avg = marksArray.length ? total / marksArray.length : 0;
        grandTotal += total;
        count += marksArray.length;
        if (avg > topAvg) { topAvg = avg; topName = s.name; }
    });
    document.getElementById('ov-avg').textContent = count ? (grandTotal / count).toFixed(1) + "%" : "0%";
    document.getElementById('ov-top').textContent = topName;
}

async function loadStudentsTable() {
    const students = await fetchStudents();
    const tbody = document.getElementById('admin-table-body');
    tbody.innerHTML = '';
    students.forEach(s => {
        tbody.innerHTML += `
            <tr>
                <td>${s.rollNo}</td>
                <td><strong>${s.name}</strong><br><small class="text-muted">User: ${s.username}</small></td>
                <td>${s.department} (Yr ${s.year})</td>
                <td><button class="btn-danger" onclick="deleteStudent('${s.rollNo}')"><i class="fa-solid fa-trash"></i></button></td>
            </tr>`;
    });
}

document.getElementById('add-student-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
        name: document.getElementById('add-name').value,
        rollNo: document.getElementById('add-roll').value,
        department: document.getElementById('add-dept').value,
        year: parseInt(document.getElementById('add-year').value),
        username: document.getElementById('add-user').value,
        password: document.getElementById('add-pass').value
    };
    try {
        const res = await fetch(`${API}/students`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await res.json();
        if(data.success) { e.target.reset(); loadStudentsTable(); alert('Student Added!'); }
        else alert(data.message);
    } catch(err) { alert('Error adding student'); }
});

async function deleteStudent(rollNo) {
    if(confirm('Delete student?')) {
        await fetch(`${API}/students/${rollNo}`, { method: 'DELETE' });
        loadStudentsTable();
    }
}

// --- DYNAMIC MARKS MANAGEMENT (WITH LIVE SEARCH) ---
async function loadMarksTable() {
    const tbody = document.getElementById('master-marks-body');
    const thead = document.getElementById('marks-table-head');
    if (!tbody || !thead) return;

    try {
        // 1. Fetch fresh data
        const res = await fetch(`${API}/students`);
        const data = await res.json();
        let students = data.success ? data.students : [];
        allStudents = students;

        // 2. Filter instantly based on search box
        const searchTerm = document.getElementById('marks-search')?.value.toLowerCase() || '';
        if (searchTerm) {
            students = students.filter(s => 
                (s.name || '').toLowerCase().includes(searchTerm) || 
                (s.rollNo || '').toLowerCase().includes(searchTerm)
            );
        }

        // 3. Dynamically build headers based on System Settings
        let headerHTML = `<tr><th>Roll No</th><th>Name</th>`;
        systemSettings.subjects.forEach(sub => headerHTML += `<th>${sub}</th>`);
        headerHTML += `<th>Overall %</th></tr>`;
        thead.innerHTML = headerHTML;

        tbody.innerHTML = '';

        // 4. Handle Empty Results
        if (students.length === 0) {
            tbody.innerHTML = `<tr><td colspan="${systemSettings.subjects.length + 3}" class="text-center text-muted" style="padding: 2rem;">No students found matching your search.</td></tr>`;
            return;
        }

        // 5. Draw Rows Safely
        students.forEach(s => {
            let mObj = {}; let total = 0;
            const marksArray = s.marks || [];

            marksArray.forEach(m => { mObj[m.subject] = m.score; total += m.score; });
            let percentage = marksArray.length ? (total / marksArray.length).toFixed(1) : 0;
            let colorClass = percentage >= (systemSettings.grading['C'] || 50) ? '#10b981' : '#ef4444';

            let rowHTML = `<tr><td><strong>${s.rollNo}</strong></td><td>${s.name}</td>`;
            systemSettings.subjects.forEach(sub => {
                rowHTML += `<td>${mObj[sub] !== undefined ? mObj[sub] : '-'}</td>`;
            });
            rowHTML += `<td><strong style="color: ${colorClass}">${percentage}%</strong></td></tr>`;
            tbody.innerHTML += rowHTML;
        });
    } catch (err) {
        console.error("Table Render Error:", err);
    }
}

document.getElementById('update-marks-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
        rollNo: document.getElementById('mark-roll').value.trim(),
        subject: document.getElementById('mark-subject').value,
        score: parseInt(document.getElementById('mark-score').value)
    };
    try {
        const res = await fetch(`${API}/marks`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await res.json();
        if(data.success) { 
            alert('Marks Updated Successfully!'); 
            e.target.reset(); 
            loadMarksTable(); 
            if (typeof loadAnalytics === "function") loadAnalytics();
        } else {
            alert('Database Error: ' + data.message);
        }
    } catch(err) { alert('System Error.'); }
});

// --- DYNAMIC ANALYTICS & GRADING ---
async function loadAnalytics() {
    const students = await fetchStudents();
    let subTotals = {}; let subCounts = {};
    systemSettings.subjects.forEach(sub => { subTotals[sub] = 0; subCounts[sub] = 0; });

    students.forEach(s => {
        const marksArray = s.marks || [];
        marksArray.forEach(m => {
            if(subTotals[m.subject] !== undefined) {
                subTotals[m.subject] += m.score;
                subCounts[m.subject]++;
            }
        });
    });

    const labels = Object.keys(subTotals);
    const averages = labels.map(l => subCounts[l] ? (subTotals[l] / subCounts[l]).toFixed(1) : 0);

    if (chartInstance) chartInstance.destroy();
    const ctx = document.getElementById('subjectBarChart').getContext('2d');
    chartInstance = new Chart(ctx, {
        type: 'bar',
        data: { labels: labels, datasets: [{ label: 'Class Average', data: averages, backgroundColor: '#4f46e5', borderRadius: 4 }] },
        options: { responsive: true, scales: { y: { beginAtZero: true, max: 100 } } }
    });
    updateSubjectStats();
}

function updateSubjectStats() {
    if(!allStudents || allStudents.length === 0) return;
    const subject = document.getElementById('analytics-subject-select').value;
    let scores = []; let leaderboardData = [];
    
    if (subject === "Overall") {
        document.getElementById('leaderboard-title').innerHTML = "Overall Leaderboard ";
        allStudents.forEach(s => {
            const marksArray = s.marks || [];
            if(marksArray.length === 0) return;
            let total = marksArray.reduce((a,b) => a+b.score, 0);
            let avg = total / marksArray.length;
            scores.push(avg);
            leaderboardData.push({ name: s.name, score: avg.toFixed(1), suffix: "%" });
        });
    } else {
        document.getElementById('leaderboard-title').innerHTML = `${subject} Leaderboard `;
        allStudents.forEach(s => {
            const marksArray = s.marks || [];
            let markObj = marksArray.find(m => m.subject === subject);
            if(markObj) {
                scores.push(markObj.score);
                leaderboardData.push({ name: s.name, score: markObj.score, suffix: " marks" });
            }
        });
    }

    if(scores.length === 0) {
        document.getElementById('stat-avg').textContent = "0%";
        document.getElementById('stat-high').textContent = "-";
        document.getElementById('stat-low').textContent = "-";
        document.getElementById('leaderboard-body').innerHTML = `<tr><td colspan="3" class="text-center">No data</td></tr>`;
        if (distChartInstance) distChartInstance.destroy();
        return;
    }

    document.getElementById('stat-avg').textContent = (scores.reduce((a,b) => a+b, 0) / scores.length).toFixed(1) + (subject === "Overall" ? "%" : "");
    document.getElementById('stat-high').textContent = Math.max(...scores) + (subject === "Overall" ? "%" : "");
    document.getElementById('stat-low').textContent = Math.min(...scores) + (subject === "Overall" ? "%" : "");

    // Calculate grade distribution array
    let dist = { fail: 0, pass: 0, good: 0, excellent: 0, outstanding: 0 };
    const g = systemSettings.grading; 
    scores.forEach(score => {
        if(score >= g['O']) dist.outstanding++;
        else if(score >= g['A']) dist.excellent++;
        else if(score >= g['B']) dist.good++;
        else if(score >= g['C']) dist.pass++;
        else dist.fail++;
    });

    if (distChartInstance) distChartInstance.destroy();
    const ctxDist = document.getElementById('distributionChart').getContext('2d');
    distChartInstance = new Chart(ctxDist, {
        type: 'doughnut',
        data: {
            labels: [`Fail (<${g['C']})`, `Pass (${g['C']}-${g['B']-1})`, `Good (${g['B']}-${g['A']-1})`, `Excellent (${g['A']}-${g['O']-1})`, `Outstanding (>=${g['O']})`],
            datasets: [{ data: [dist.fail, dist.pass, dist.good, dist.excellent, dist.outstanding], backgroundColor: ['#ef4444', '#f97316', '#eab308', '#3b82f6', '#10b981'], borderWidth: 0 }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '70%', plugins: { legend: { position: 'right', labels: { boxWidth: 10, padding: 10, font: { size: 10 } } } } }
    });

    leaderboardData.sort((a,b) => b.score - a.score);
    document.getElementById('leaderboard-body').innerHTML = leaderboardData.slice(0,5).map((s, i) => `<tr><td>${i+1}</td><td>${s.name}</td><td><strong>${s.score}${s.suffix}</strong></td></tr>`).join('');

    if (chartInstance) {
        chartInstance.data.datasets[0].backgroundColor = chartInstance.data.labels.map(l => (subject === "Overall" || l === subject) ? '#4f46e5' : '#e2e8f0');
        chartInstance.update(); 
    }
}

// --- DYNAMIC PDF & CSV REPORTS ---
async function loadReportsTab() {
    const students = await fetchStudents();
    const select = document.getElementById('report-student-select');
    select.innerHTML = '<option value="">Select a Student...</option>';
    students.sort((a,b) => a.name.localeCompare(b.name)).forEach(s => {
        select.innerHTML += `<option value="${s.rollNo}">${s.name} (${s.rollNo})</option>`;
    });
}

function generateClassPDF() {
    if(!allStudents || allStudents.length === 0) return alert("No data to export.");
    const { jsPDF } = window.jspdf; const doc = new jsPDF('landscape'); 
    doc.setFontSize(18); doc.text("Class Master Performance Report", 14, 20);
    
    const headRow = ['#', 'Roll No', 'Name', 'Dept', ...systemSettings.subjects, 'Overall %', 'Status'];
    const tableData = allStudents.map((s, index) => {
        let mObj = {}; let total = 0;
        const marksArray = s.marks || [];
        marksArray.forEach(m => { mObj[m.subject] = m.score; total += m.score; });
        let percent = marksArray.length ? (total / marksArray.length).toFixed(1) : 0;
        
        let rowData = [index + 1, s.rollNo, s.name, s.department];
        systemSettings.subjects.forEach(sub => { rowData.push(mObj[sub] !== undefined ? mObj[sub] : '-'); });
        rowData.push(`${percent}%`, percent >= systemSettings.grading['C'] ? "PASS" : "FAIL");
        return rowData;
    });

    doc.autoTable({ startY: 30, head: [headRow], body: tableData, theme: 'grid', headStyles: { fillColor: [79, 70, 229] }});
    doc.save("Class_Master_Report.pdf");
}

function generateCSV() {
    let csv = "Roll No,Name,Department,Year," + systemSettings.subjects.join(",") + ",Percentage\n";
    allStudents.forEach(s => {
        let mObj = {}; let total = 0;
        const marksArray = s.marks || [];
        marksArray.forEach(m => { mObj[m.subject] = m.score; total += m.score; });
        let avg = (total / marksArray.length || 0).toFixed(1);
        csv += `${s.rollNo},${s.name},${s.department},${s.year},`;
        systemSettings.subjects.forEach(sub => csv += `${mObj[sub] !== undefined ? mObj[sub] : 0},`);
        csv += `${avg}%\n`;
    });
    const a = document.createElement('a');
    a.setAttribute('href', window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' })));
    a.setAttribute('download', 'class_report.csv'); a.click();
}

function generateIndividualPDF() {
    const rollNo = document.getElementById('report-student-select').value;
    if(!rollNo) return alert("Please select a student first.");
    const student = allStudents.find(s => s.rollNo === rollNo);

    const { jsPDF } = window.jspdf; const doc = new jsPDF();
    doc.setFontSize(22); doc.setTextColor(79, 70, 229); doc.text("Academic Transcript", 105, 20, null, null, "center");
    doc.setFontSize(12); doc.setTextColor(0, 0, 0);
    doc.text(`Name: ${student.name}`, 14, 40); doc.text(`Roll No: ${student.rollNo}`, 120, 40);
    
    let total = 0; const g = systemSettings.grading;
    const marksArray = student.marks || [];
    const tableData = marksArray.map(m => {
        total += m.score;
        let grade = m.score >= g['O'] ? 'O' : m.score >= g['A+'] ? 'A+' : m.score >= g['A'] ? 'A' : m.score >= g['B'] ? 'B' : m.score >= g['C'] ? 'C' : 'F';
        return [m.subject, 100, m.score, grade];
    });

    doc.autoTable({ startY: 55, head: [['Subject Name', 'Max Marks', 'Marks Obtained', 'Grade']], body: tableData, theme: 'striped' });
    let percent = marksArray.length ? (total / marksArray.length).toFixed(1) : 0;
    doc.text(`Total Percentage: ${percent}%`, 14, doc.lastAutoTable.finalY + 20);
    doc.save(`${student.name}_Transcript.pdf`);
}

// ==================== SYSTEM CONTROLS SYNC ====================
async function fetchSettings() {
    try {
        const res = await fetch(`${API}/settings`);
        const data = await res.json();
        if (data.success && data.settings) {
            systemSettings = data.settings;
            // Fallback safety
            if (!systemSettings.subjects || systemSettings.subjects.length === 0) {
                systemSettings.subjects = ['Web Dev', 'DBMS', 'OS', 'Math'];
            }
            updateDynamicDropdowns();
        }
    } catch (err) { 
        console.error("Failed to fetch settings, using defaults."); 
        systemSettings.subjects = ['Web Dev', 'DBMS', 'OS', 'Math'];
        updateDynamicDropdowns();
    }
}

function updateDynamicDropdowns() {
    let optionsHTML = systemSettings.subjects.map(s => `<option value="${s}">${s}</option>`).join('');
    const markSub = document.getElementById('mark-subject');
    if(markSub) markSub.innerHTML = optionsHTML;
    const analyticsSub = document.getElementById('analytics-subject-select');
    if(analyticsSub) analyticsSub.innerHTML = `<option value="Overall">Overall (All Subjects)</option>` + optionsHTML;
}

function renderSettingsPage() {
    document.getElementById('settings-subject-list').innerHTML = systemSettings.subjects.map(sub => `<tr><td><strong>${sub}</strong></td><td><button class="btn-danger" style="padding: 4px 8px;" onclick="removeSubject('${sub}')"><i class="fa-solid fa-xmark"></i></button></td></tr>`).join('');
    document.getElementById('grade-O').value = systemSettings.grading['O'] || 90;
    document.getElementById('grade-A+').value = systemSettings.grading['A+'] || 80;
    document.getElementById('grade-A').value = systemSettings.grading['A'] || 70;
    document.getElementById('grade-B').value = systemSettings.grading['B'] || 60;
    document.getElementById('grade-C').value = systemSettings.grading['C'] || 50;
}

async function addSubject() {
    const input = document.getElementById('new-subject-input');
    const newSub = input.value.trim();
    if (!newSub || systemSettings.subjects.includes(newSub)) return alert("Invalid subject");
    systemSettings.subjects.push(newSub);
    await saveSettingsToDB();
    input.value = '';
}

async function removeSubject(subName) {
    if(!confirm(`Remove ${subName} from ALL students?`)) return;
    systemSettings.subjects = systemSettings.subjects.filter(s => s !== subName);
    await saveSettingsToDB();
}

async function saveGradingSystem() {
    systemSettings.grading = {
        'O': parseInt(document.getElementById('grade-O').value),
        'A+': parseInt(document.getElementById('grade-A+').value),
        'A': parseInt(document.getElementById('grade-A').value),
        'B': parseInt(document.getElementById('grade-B').value),
        'C': parseInt(document.getElementById('grade-C').value)
    };
    await saveSettingsToDB();
    alert("Grading Scale saved!");
}

async function saveSettingsToDB() {
    await fetch(`${API}/settings`, { 
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, 
        body: JSON.stringify({ subjects: systemSettings.subjects, grading: systemSettings.grading }) 
    });
    updateDynamicDropdowns(); 
    renderSettingsPage();
}

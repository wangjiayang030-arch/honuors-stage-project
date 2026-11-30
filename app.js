// Main application logic
const form = document.getElementById("workout-form");
const workoutList = document.getElementById("workout-list");
const statsSummary = document.getElementById("stats-summary");
const chartCanvas = document.getElementById("weightChart");
const exportBtn = document.getElementById("exportBtn");
const importBtn = document.getElementById("importBtn");
const importFileInput = document.getElementById("importFileInput");

const sections = document.querySelectorAll(".section");
const navLinks = document.querySelectorAll(".navbar a");
let workoutChart = null;

// ---------- Shared input validation ----------
function validateWorkoutInput(exerciseName, sets, reps, weight) {
    const s = Number(sets);
    const r = Number(reps);
    const w = Number(weight);

    if (!exerciseName || exerciseName.trim() === "") {
        return { ok: false, msg: "Please fill exercise name" };
    }
    if (s < 1 || r < 1) {
        return { ok: false, msg: "Sets and reps must be at least 1." };
    }
    if (w < 0) {
        return { ok: false, msg: "Weight cannot be negative." };
    }
    return { ok: true };
}

// ---------- Navigation section switch ----------
function showSection(id) {
    sections.forEach(s => (s.style.display = "none"));
    document.getElementById(id).style.display = "block";
    if (id === "analytics-section") renderAnalytics();
}

navLinks.forEach(link => {
    link.addEventListener("click", (e) => {
        e.preventDefault();
        showSection(link.dataset.target);
    });
});

// ---------- Render workout cards (textContent to avoid XSS) ----------
async function renderWorkouts() {
    await dbReadyPromise;
    const workouts = await getAllWorkouts();
    workoutList.innerHTML = "";

    if (workouts.length === 0) {
        workoutList.innerHTML = "<p>No workouts recorded yet.</p>";
        return;
    }

    workouts.forEach(item => {
        const card = document.createElement("div");
        card.className = "workout-card";

        const h3 = document.createElement("h3");
        h3.textContent = item.exerciseName;

        const p1 = document.createElement("p");
        p1.textContent = `Sets: ${item.sets} | Reps: ${item.reps} | Weight: ${item.weight} kg`;

        const p2 = document.createElement("p");
        p2.textContent = `Date: ${item.date}`;

        const btnEdit = document.createElement("button");
        btnEdit.className = "edit-btn";
        btnEdit.dataset.id = item.id;
        btnEdit.textContent = "Edit";

        const btnDel = document.createElement("button");
        btnDel.className = "delete-btn";
        btnDel.dataset.id = item.id;
        btnDel.textContent = "Delete";

        card.appendChild(h3);
        card.appendChild(p1);
        card.appendChild(p2);
        card.appendChild(btnEdit);
        card.appendChild(btnDel);
        workoutList.appendChild(card);
    });

    document.querySelectorAll(".delete-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
            const id = Number(btn.dataset.id);
            await deleteWorkout(id);
            await renderWorkouts();
            await renderAnalytics();
        });
    });
}

// ---------- Analytics: stats + multi-line chart grouped by exercise ----------
async function renderAnalytics() {
    await dbReadyPromise;
    const workouts = await getAllWorkouts();

    if (workouts.length === 0) {
        statsSummary.innerHTML = "<p>No workout data yet. Please add workout records.</p>";
        if (workoutChart) {
            workoutChart.destroy();
            workoutChart = null;
        }
        return;
    }

    const totalRecords = workouts.length;
    const totalSets = workouts.reduce((sum, w) => sum + Number(w.sets), 0);
    const maxWeight = Math.max(...workouts.map(w => Number(w.weight)));

    statsSummary.innerHTML = `
        <div class="stats-box">
            <p>Total workout entries: <strong>${totalRecords}</strong></p>
            <p>Total sets completed: <strong>${totalSets}</strong></p>
            <p>Max weight lifted (kg): <strong>${maxWeight}</strong></p>
        </div>
    `;

    // Group records by exercise name
    const groupMap = new Map();
    workouts.forEach(w => {
        const name = w.exerciseName.trim();
        if (!groupMap.has(name)) groupMap.set(name, []);
        groupMap.get(name).push(w);
    });

    const allDates = [...new Set(workouts.map(i => i.date))]
        .sort((a, b) => new Date(a) - new Date(b));

    const colorPalette = ["#27ae60", "#3498db", "#e74c3c", "#f39c12", "#9b59b6", "#1abc9c"];
    const datasets = [];
    let colorIdx = 0;

    for (const [exName, records] of groupMap.entries()) {
        const sorted = [...records].sort((a, b) => new Date(a.date) - new Date(b.date));
        const dataPoints = allDates.map(d => {
            const found = sorted.find(r => r.date === d);
            return found ? Number(found.weight) : null;
        });

        datasets.push({
            label: exName,
            data: dataPoints,
            borderColor: colorPalette[colorIdx % colorPalette.length],
            backgroundColor: colorPalette[colorIdx % colorPalette.length] + "22",
            fill: false,
            tension: 0.2,
            // Keep the line connected across missing dates instead of breaking
            spanGaps: true
        });
        colorIdx++;
    }

    if (workoutChart) workoutChart.destroy();

    workoutChart = new Chart(chartCanvas, {
        type: "line",
        data: {
            labels: allDates,
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, title: { display: true, text: "Weight (kg)" } },
                x: { title: { display: true, text: "Date" } }
            }
        }
    });
}

// ---------- Export JSON backup ----------
async function exportWorkoutBackup() {
    await dbReadyPromise;
    const list = await getAllWorkouts();
    const jsonStr = JSON.stringify(list, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "workout_backup.json";
    a.click();
    URL.revokeObjectURL(url);
}

// ---------- Import JSON backup ----------
async function importWorkoutBackup() {
    importFileInput.click();

    importFileInput.onchange = async (ev) => {
        const file = ev.target.files[0];
        if (!file) return;
        try {
            const text = await file.text();
            const importedArray = JSON.parse(text);
            if (!Array.isArray(importedArray)) {
                alert("Invalid backup file format");
                return;
            }
            await dbReadyPromise;
            let okCount = 0;
            for (const item of importedArray) {
                const validate = validateWorkoutInput(item.exerciseName, item.sets, item.reps, item.weight);
                if (!validate.ok) continue;
                // Drop the original id so IndexedDB assigns a new auto-increment id
                await saveWorkout({
                    exerciseName: item.exerciseName.trim(),
                    sets: Number(item.sets),
                    reps: Number(item.reps),
                    weight: Number(item.weight),
                    date: item.date
                });
                okCount++;
            }
            alert(`Successfully imported ${okCount} workout records (skipped invalid entries)`);
            await renderWorkouts();
            await renderAnalytics();
        } catch (err) {
            console.error(err);
            alert("Failed to import file, check JSON format");
        }
        importFileInput.value = "";
    };
}

// ---------- Form submit ----------
form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const exName = document.getElementById("exercise-name").value.trim();
    const setsVal = document.getElementById("sets").value;
    const repsVal = document.getElementById("reps").value;
    const weightVal = document.getElementById("weight").value;

    const validate = validateWorkoutInput(exName, setsVal, repsVal, weightVal);
    if (!validate.ok) {
        alert(validate.msg);
        return;
    }

    await dbReadyPromise;
    const workoutEntry = {
        exerciseName: exName,
        sets: Number(setsVal),
        reps: Number(repsVal),
        weight: Number(weightVal),
        date: document.getElementById("workout-date").value
    };

    await saveWorkout(workoutEntry);
    form.reset();
    await renderWorkouts();
    await renderAnalytics();
});

exportBtn.addEventListener("click", exportWorkoutBackup);
importBtn.addEventListener("click", importWorkoutBackup);

// ---------- Edit feature ----------
const editModal = document.getElementById("editModal");
const editIdInput = document.getElementById("edit-id");
const editExerciseName = document.getElementById("edit-exercise-name");
const editSets = document.getElementById("edit-sets");
const editReps = document.getElementById("edit-reps");
const editWeight = document.getElementById("edit-weight");
const editDate = document.getElementById("edit-date");
const btnSaveEdit = document.getElementById("saveEdit");
const btnCancelEdit = document.getElementById("cancelEdit");

document.addEventListener("click", async (e) => {
    if (e.target.classList.contains("edit-btn")) {
        const id = Number(e.target.dataset.id);
        const all = await getAllWorkouts();
        const record = all.find(r => r.id === id);
        if (!record) return;

        editIdInput.value = record.id;
        editExerciseName.value = record.exerciseName;
        editSets.value = record.sets;
        editReps.value = record.reps;
        editWeight.value = record.weight;
        editDate.value = record.date;
        editModal.style.display = "block";
    }
});

btnCancelEdit.addEventListener("click", () => {
    editModal.style.display = "none";
});

btnSaveEdit.addEventListener("click", async () => {
    const exName = editExerciseName.value.trim();
    const setsVal = editSets.value;
    const repsVal = editReps.value;
    const weightVal = editWeight.value;

    const validate = validateWorkoutInput(exName, setsVal, repsVal, weightVal);
    if (!validate.ok) {
        alert(validate.msg);
        return;
    }

    const updated = {
        id: Number(editIdInput.value),
        exerciseName: exName,
        sets: Number(setsVal),
        reps: Number(repsVal),
        weight: Number(weightVal),
        date: editDate.value
    };

    await updateWorkout(updated);
    editModal.style.display = "none";
    await renderWorkouts();
    await renderAnalytics();
});

// ---------- Initial load ----------
window.onload = async () => {
    await dbReadyPromise;
    await renderWorkouts();
    showSection("log-section");
};

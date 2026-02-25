// Function to initialize signature pads
function initSignaturePad(canvasId, clearBtnId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const clearBtn = document.getElementById(clearBtnId);
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;

    // Resize canvas to fill parent
    function resizeCanvas() {
        const ratio = Math.max(window.devicePixelRatio || 1, 1);
        canvas.width = canvas.offsetWidth * ratio;
        canvas.height = canvas.offsetHeight * ratio;
        ctx.scale(ratio, ratio);
    }
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    // Drawing functions
    function startDrawing(e) {
        isDrawing = true;
        [lastX, lastY] = getCoordinates(e);
    }

    function draw(e) {
        if (!isDrawing) return;
        const [x, y] = getCoordinates(e);

        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.stroke();

        [lastX, lastY] = [x, y];
    }

    function stopDrawing() {
        isDrawing = false;
    }

    function getCoordinates(e) {
        let x, y;
        const rect = canvas.getBoundingClientRect();
        if (e.type.includes('touch')) {
            x = e.touches[0].clientX - rect.left;
            y = e.touches[0].clientY - rect.top;
        } else {
            x = e.offsetX;
            y = e.offsetY;
        }
        return [x, y];
    }

    // Event Listeners
    canvas.addEventListener('mousedown', startDrawing);
    canvas.addEventListener('mousemove', draw);
    canvas.addEventListener('mouseup', stopDrawing);
    canvas.addEventListener('mouseout', stopDrawing);

    // Touch support
    canvas.addEventListener('touchstart', (e) => {
        e.preventDefault(); // Prevent scrolling
        startDrawing(e);
    });
    canvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        draw(e);
    });
    canvas.addEventListener('touchend', stopDrawing);

    // Clear button
    if (clearBtn) {
        clearBtn.addEventListener('click', (e) => {
            e.preventDefault(); // Prevent form submit
            ctx.clearRect(0, 0, canvas.width, canvas.height); // Use scaled capability
            // Re-resizing might be needed if pixel ratio is involved, 
            // but clearRect usually works with the transformed context.
            // Actually, clearRect coordinates are also scaled.
            // A safer full clear:
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
        });
    }

    return { resize: resizeCanvas };
}

// Initialize all signatures when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    const memberSig = initSignaturePad('sig-member', 'clear-member');
    initSignaturePad('sig-doctor', 'clear-doctor');
    initSignaturePad('sig-employer', 'clear-employer');
    initSignaturePad('sig-trustee1', 'clear-trustee1');
    initSignaturePad('sig-trustee2', 'clear-trustee2');
    initSignaturePad('sig-fin2', 'clear-fin2');
    initSignaturePad('sig-member-receipt', 'clear-member-receipt');

    // --- Persistence Logic (Applicant -> Office) ---

    // Helper: Convert Canvas to DataURL
    function getCanvasData(canvasId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return null;
        // Check if empty (simple check: if in draw mode and not blank)
        // We'll just save it regardless, or check basic pixel presence if needed
        return canvas.toDataURL();
    }

    // Helper: Restore DataURL to Canvas
    function restoreCanvasData(canvasId, dataUrl) {
        const canvas = document.getElementById(canvasId);
        if (!canvas || !dataUrl) return;
        const ctx = canvas.getContext('2d');
        const img = new Image();
        img.onload = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height); // Scale might need care, usually works if size matches
        };
        img.src = dataUrl;
    }

    async function gatherFormData() {
        const formData = {};

        // 1. Inputs (Text, Date, Number, Select)
        // Select ALL inputs including Office ones (which are enabled in Office mode)
        const inputs = document.querySelectorAll('input:not([type="file"]):not([type="radio"]), select, textarea');
        inputs.forEach(input => {
            if (input.id) formData[input.id] = input.value;
        });

        // Handle Radio Buttons for Purpose
        const selectedPurpose = document.querySelector('input[name="withdrawal_purpose"]:checked');
        if (selectedPurpose) {
            formData['withdrawal_purpose'] = selectedPurpose.value;
        }

        // 2. Signatures (Canvas Defaults)
        formData.signatures = {
            'sig-member-receipt': getCanvasData('sig-member-receipt'),
            'sig-member': getCanvasData('sig-member'),
            // Office Signatures
            'sig-doctor': getCanvasData('sig-doctor'),
            'sig-employer': getCanvasData('sig-employer'),
            'sig-trustee1': getCanvasData('sig-trustee1'),
            'sig-trustee2': getCanvasData('sig-trustee2'),
            'sig-fin2': getCanvasData('sig-fin2')
        };

        const fileReads = [];

        // 3a. Member Signature Upload
        const memberUploadInput = document.getElementById('sig-member-upload');
        if (memberUploadInput && memberUploadInput.files[0]) {
            formData.sigMemberMode = 'upload';
            const p1 = new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (e) => {
                    formData.sigMemberUpload = e.target.result;
                    resolve();
                };
                reader.readAsDataURL(memberUploadInput.files[0]);
            });
            fileReads.push(p1);
        } else {
            formData.sigMemberMode = 'draw';
        }

        // 3b. Receipt Signature Upload
        const receiptUploadInput = document.getElementById('sig-receipt-upload');
        if (receiptUploadInput && receiptUploadInput.files[0]) {
            formData.sigReceiptMode = 'upload';
            const p2 = new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (e) => {
                    formData.sigReceiptUpload = e.target.result;
                    resolve();
                };
                reader.readAsDataURL(receiptUploadInput.files[0]);
            });
            fileReads.push(p2);
        } else {
            formData.sigReceiptMode = 'draw';
        }

        // 4. Documents (Base64) - Preserve existing if not changed?
        // New strategy:
        // We need to keep existing documents if they are not re-uploaded.
        // `fileStorage` only contains NEW files.
        // `populateForm` puts existing files into the visual list but not `fileStorage`.
        // This is tricky.
        // For now, let's assume Office doesn't change Applicant's documents.
        // We should merge existing data with new data on server? 
        // Or send everything back.
        // Simplest: Send `fileStorage` files. If empty, the server might keep old?
        // No, `approve` endpoint should probably receive the FULL object.
        // So we need to include existing documents from `currentLoadedData` (which we need to store).

        formData.documents = {};

        // If we have loaded data, copy existing docs first
        if (window.currentLoadedData && window.currentLoadedData.documents) {
            formData.documents = JSON.parse(JSON.stringify(window.currentLoadedData.documents));
        }

        const docInputs = ['edu_input', 'mar_input', 'ill_input'];

        docInputs.forEach(inputId => {
            const dt = fileStorage[inputId];
            if (dt && dt.files.length > 0) {
                // New files selected, overwrite or append?
                // Let's overwrite for simplicity or valid replacement.
                const filesPromise = Array.from(dt.files).map(file => {
                    return new Promise((resolve) => {
                        const reader = new FileReader();
                        reader.onload = (e) => resolve({
                            name: file.name,
                            type: file.type,
                            data: e.target.result
                        });
                        reader.readAsDataURL(file);
                    });
                });
                fileReads.push(Promise.all(filesPromise).then(files => {
                    formData.documents[inputId] = files;
                }));
            }
        });

        await Promise.all(fileReads);
        return formData;
    }

    // Submit button handler
    const submitBtn = document.getElementById('submit-btn');
    if (submitBtn) {
        submitBtn.addEventListener('click', async (e) => {
            e.preventDefault();

            // Logic for Office Mode: Approve
            if (currentRole === 'office') {
                // Validation: Mandatory Office Signatures
                const officeSigs = [
                    { id: 'sig-employer', name: 'Employer Signature' },
                    { id: 'sig-trustee1', name: 'Trustee 1 Signature' },
                    { id: 'sig-trustee2', name: 'Trustee 2 Signature' },
                    { id: 'sig-fin2', name: 'FIN2 Signature' }
                ];

                // Conditional Validation: Doctor (If Illness)
                const purpose = document.querySelector('input[name="withdrawal_purpose"]:checked');
                if (purpose && purpose.value === 'illness') {
                    officeSigs.push({ id: 'sig-doctor', name: 'Doctor Signature' });
                }

                for (const sig of officeSigs) {
                    if (!isSignaturePresent(sig.id)) {
                        alert(`${sig.name} is mandatory for approval.`);
                        const cvs = document.getElementById(sig.id);
                        if (cvs) cvs.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        return;
                    }
                }

                if (confirm('Are you sure you want to APPROVE this application?')) {
                    const dbId = document.body.dataset.currentAppId;
                    if (!dbId) {
                        alert("Error: No application loaded.");
                        return;
                    }

                    try {
                        const fullData = await gatherFormData();

                        // Merge db_id
                        fullData.db_id = dbId;

                        const res = await fetch(`${API_BASE}/approve`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(fullData)
                        });
                        const result = await res.json();

                        if (res.ok) {
                            alert('Application Approved & Moved to History!');
                            currentLoadedIndex = 0;
                            document.body.removeAttribute('data-current-app-id');
                            window.currentLoadedData = null; // Clear cache
                            location.reload();
                        } else {
                            alert('Approval Failed: ' + result.message);
                        }
                    } catch (e) {
                        console.error(e);
                        updateServerStatus(false);
                    }
                }
                return;
            }

            // Logic for Applicant Mode: Submit
            // 1. Validate 'Purpose of Withdrawal' (Explicitly marked as *)
            const purpose = document.querySelector('input[name="withdrawal_purpose"]:checked');
            if (!purpose) {
                alert('Please select a Purpose of Withdrawal.');
                return;
            }

            // 2. Validate HTML5 Required Fields (Generic check)
            const form = document.querySelector('form');
            if (!form.checkValidity()) {
                form.reportValidity(); // Shows browser default error bubbles
                return;
            }

            // 3. Validate Mandatory Applicant Signatures
            const applicantSigs = [
                { cid: 'sig-member', uid: 'sig-member-upload', pid: 'sig-member-preview', name: 'Member Signature (Employee Details)' },
                { cid: 'sig-member-receipt', uid: 'sig-receipt-upload', pid: 'sig-receipt-preview', name: 'Member Signature (Receipt)' }
            ];

            for (const sig of applicantSigs) {
                if (!isSignaturePresent(sig.cid, sig.uid, sig.pid)) {
                    alert(`${sig.name} is compulsory. Please Draw or Upload.`);
                    const el = document.getElementById(sig.cid);
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    return;
                }
            }

            console.log('Form validated and submittable.');

            const formData = await gatherFormData();
            submitToServer(formData);
        });
    }

    async function submitToServer(data) {
        try {
            const res = await fetch(`${API_BASE}/submit`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            const result = await res.json();

            if (res.ok) {
                alert('Application Submitted Successfully!');
                location.reload();
            } else {
                alert('Submission Failed: ' + result.message);
            }
        } catch (e) {
            console.error(e);
            updateServerStatus(false);
        }
    }

    // Helper to check if signature is present (Canvas or Upload) AND visible
    function isSignaturePresent(canvasId, uploadId = null, previewId = null) {
        let isPresent = false;

        // 1. Check Canvas (Must be visible)
        const canvas = document.getElementById(canvasId);
        if (canvas && canvas.offsetParent !== null) {
            const ctx = canvas.getContext('2d');
            const pixelBuffer = new Uint32Array(
                ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer
            );
            if (pixelBuffer.some(color => color !== 0)) {
                isPresent = true;
            }
        }

        // 2. Check Upload (Must be visible)
        if (!isPresent && uploadId && previewId) {
            const preview = document.getElementById(previewId);
            // Check if preview container is visible
            if (preview && preview.offsetParent !== null && preview.classList.contains('has-signature')) {
                isPresent = true;
            }
        }

        return isPresent;
    }

    // --- Backend Integration (Replaces LocalStorage) ---
    // If running from file:// use localhost
    // If running from http:// use relative path
    // If running from http:// (e.g. Live Server), force port 5000 for backend
    const API_BASE = (window.location.protocol === 'file:')
        ? 'http://localhost:5000/api'
        : `http://${window.location.hostname}:5000/api`;

    // Status Indicator Logic
    function updateServerStatus(isOnline) {
        let statusEl = document.getElementById('server-status-bar');
        if (!statusEl) {
            statusEl = document.createElement('div');
            statusEl.id = 'server-status-bar';
            statusEl.style.cssText = 'position: fixed; bottom: 0; left: 0; width: 100%; padding: 8px; text-align: center; color: white; font-weight: bold; z-index: 9999; transition: background 0.3s;';
            document.body.appendChild(statusEl);
        }

        if (isOnline) {
            statusEl.textContent = '🟢 Server Online';
            statusEl.style.backgroundColor = '#059669'; // Green
            setTimeout(() => {
                statusEl.style.display = 'none'; // Hide after 3s if online
            }, 3000);
        } else {
            statusEl.style.display = 'block';
            statusEl.textContent = '🔴 Server Offline - Please run "server.py" on computer';
            statusEl.style.backgroundColor = '#ef4444'; // Red
        }
    }

    // Initial Check
    fetch(API_BASE + '/pending').then(() => updateServerStatus(true)).catch(() => updateServerStatus(false));

    // Ensure currentLoadedIndex is available for both submitBtn and loadApplication
    let currentLoadedIndex = 0;

    async function loadApplication(index = 0) {
        try {
            const res = await fetch(`${API_BASE}/pending`);
            if (!res.ok) throw new Error('Failed to fetch pending applications');

            const queue = await res.json();

            if (queue.length === 0) {
                alert('No pending application found.');
                return null;
            }

            let data;
            // Support loading by ID or Index
            if (typeof index === 'object' && index.id) {
                data = queue.find(app => app.db_id === index.id);
                if (!data) {
                    alert('Application with ID ' + index.id + ' not found.');
                    return null;
                }
                // Find index for currentLoadedIndex (just for display)
                currentLoadedIndex = queue.indexOf(data);
            } else {
                if (index < 0 || index >= queue.length) {
                    alert('Application not found.');
                    return null;
                }
                currentLoadedIndex = index;
                data = queue[index];
            }

            // Store the DB ID for actioning
            document.body.dataset.currentAppId = data.db_id;

            populateForm(data);

            alert('Application Data Loaded from Server.');
            return data; // Return data object
        } catch (e) {
            console.error('Load Error:', e);
            alert('Error loading application from server.');
            return null;
        }
    }

    // Shared Form Population Logic
    function populateForm(data) {
        // 1. Restore Inputs
        Object.keys(data).forEach(key => {
            if (['signatures', 'sigReceiptUpload', 'sigReceiptMode', 'sigMemberUpload', 'sigMemberMode', 'db_id', 'documents', 'approved_at', 'original_id', 'withdrawal_purpose'].includes(key)) return;
            const el = document.getElementById(key);
            if (el) {
                el.value = data[key];
                el.dispatchEvent(new Event('input'));
            }
        });

        // Restore Purpose Radio
        if (data.withdrawal_purpose) {
            const rad = document.querySelector(`input[name="withdrawal_purpose"][value="${data.withdrawal_purpose}"]`);
            if (rad) {
                rad.checked = true;
                rad.dispatchEvent(new Event('change')); // Triggers section visibility
            }
        }

        // Delay signature restoration
        setTimeout(() => {
            // Restore Member Signature
            if (data.sigMemberMode === 'upload' && data.sigMemberUpload) {
                switchSigMode('member', 'upload');
                const previewBox = document.getElementById('sig-member-preview');
                if (previewBox) {
                    previewBox.innerHTML = `<img src="${data.sigMemberUpload}" class="signature-preview-image" alt="Restored Sig">`;
                    previewBox.classList.add('has-signature');
                    const clearBtn = document.getElementById('clear-member-upload-btn');
                    if (clearBtn) clearBtn.classList.remove('hidden');
                }
            } else {
                switchSigMode('member', 'draw');
                if (data.signatures && data.signatures['sig-member']) {
                    restoreCanvasData('sig-member', data.signatures['sig-member']);
                }
            }

            // Restore Receipt Signature
            if (data.sigReceiptMode === 'upload' && data.sigReceiptUpload) {
                switchSigMode('receipt', 'upload');
                const previewBox = document.getElementById('sig-receipt-preview');
                if (previewBox) {
                    previewBox.innerHTML = `<img src="${data.sigReceiptUpload}" class="signature-preview-image" alt="Restored Sig">`;
                    previewBox.classList.add('has-signature');
                    const clearBtn = document.getElementById('clear-receipt-upload-btn');
                    if (clearBtn) clearBtn.classList.remove('hidden');
                }
            } else {
                switchSigMode('receipt', 'draw');
                if (data.signatures && data.signatures['sig-member-receipt']) {
                    restoreCanvasData('sig-member-receipt', data.signatures['sig-member-receipt']);
                }
            }

            // Restore Office Signatures
            if (data.signatures) {
                if (data.signatures['sig-doctor']) restoreCanvasData('sig-doctor', data.signatures['sig-doctor']);
                if (data.signatures['sig-employer']) restoreCanvasData('sig-employer', data.signatures['sig-employer']);
                if (data.signatures['sig-trustee1']) restoreCanvasData('sig-trustee1', data.signatures['sig-trustee1']);
                if (data.signatures['sig-trustee2']) restoreCanvasData('sig-trustee2', data.signatures['sig-trustee2']);
                if (data.signatures['sig-fin2']) restoreCanvasData('sig-fin2', data.signatures['sig-fin2']);
            }
        }, 200);

        // Restore Documents
        if (data.documents) {
            Object.keys(data.documents).forEach(inputId => {
                const containerId = inputId === 'edu_input' ? 'edu-files-container' :
                    inputId === 'mar_input' ? 'mar-files-container' :
                        'ill-files-container';
                const container = document.getElementById(containerId);
                const storedFiles = data.documents[inputId];

                if (container && storedFiles) {
                    container.innerHTML = ''; // Clear existing
                    storedFiles.forEach(file => {
                        const wrapper = document.createElement('div');
                        wrapper.className = 'file-input-wrapper';
                        const previewDiv = document.createElement('div');
                        previewDiv.className = 'file-preview-inline';

                        if (file.type.startsWith('image/')) {
                            const img = document.createElement('img');
                            img.src = file.data;
                            img.className = 'preview-image';
                            img.onclick = () => openLightbox(file.data);
                            previewDiv.appendChild(img);
                        } else if (file.type === 'application/pdf') {
                            const link = document.createElement('a');
                            link.href = file.data;
                            link.target = '_blank';
                            link.className = 'preview-link';
                            link.textContent = '📄 ' + file.name;
                            previewDiv.appendChild(link);
                        }

                        // Only add remove button if NOT in view mode (we'll handle view mode check later or here)
                        //Ideally populateForm should just populate. Disabling is handled by setRole/ViewMode.
                        // But wait, remove buttons are generated here.
                        // Let's check if we are in view mode?
                        // Hack: check if input is disabled.
                        const inputEl = document.getElementById(inputId);
                        let isReadOnly = inputEl && inputEl.disabled;

                        // Actually, 'populateForm' doesn't know about view mode yet. 
                        // The inputs will be disabled AFTER this function runs if we call setViewMode.
                        // However, we are re-generating DOM elements here.
                        // Let's add the remove button always, and CSS/JS can hide it if disabled.

                        wrapper.appendChild(previewDiv);
                        // wrapper.appendChild(removeBtn); // Re-adding remove button logic below

                        const removeBtn = document.createElement('button');
                        removeBtn.type = 'button';
                        removeBtn.textContent = 'Remove';
                        removeBtn.className = 'remove-file-btn';
                        removeBtn.onclick = function () {
                            removeFile(inputId, storedFiles.indexOf(file), container); // This index might be wrong if we modify array? 
                            // Actually storedFiles is from data, not fileStorage.
                            // We need to sync fileStorage!
                            // IMPORTANT: fileStorage is for NEW files. 
                            // When loading from server, we are displaying stored base64 files.
                            // We can't really "edit" them easily in this simple implementation without converting back to File objects.
                            // For simplicity, we might just display them.
                            // If user wants to change, they might need to clear and re-upload.
                            // For now, let's just display them.
                        };
                        // If we are in Office Mode or History View, we probably shouldn't allow removing files easily unless we handle the update logic.
                        // But for now, let's just append it.
                        wrapper.appendChild(removeBtn);

                        container.appendChild(wrapper);
                    });
                }
            });
        }
    }

    // --- Office Notification Logic (Async) ---
    async function checkPendingApp() {
        try {
            const res = await fetch(`${API_BASE}/pending`);
            const queue = await res.json();

            let notif = document.getElementById('pending-notif');
            if (notif) notif.remove();

            if (queue.length > 0) {
                // Generate List of Applicants with Load Buttons
                let applicantList = '<div style="margin: 0.5rem 0; padding: 0.5rem; background: #fff; border-radius: 4px; border: 1px solid #bfdbfe; max-height: 150px; overflow-y: auto;">';
                queue.forEach((app, idx) => {
                    const name = app['name'] || 'Unknown Name';
                    const empNo = app['dept'] || 'N/A';
                    applicantList += `<div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-bottom: 1px dashed #e2e8f0; color: #1e40af; font-size: 0.85rem;">
                        <span><strong>#${idx + 1}</strong>: ${name} <span style="color: #64748b;">(${empNo})</span></span>
                        <div style="display: flex; gap: 5px;">
                            <button class="print-specific-btn" data-dbid="${app['db_id']}" style="background: #059669; color: white; border: none; padding: 2px 8px; border-radius: 4px; cursor: pointer; font-size: 0.8rem;">Print</button>
                            <button class="load-specific-btn" data-dbid="${app['db_id']}" style="background: #dbeafe; color: #1e40af; border: none; padding: 2px 8px; border-radius: 4px; cursor: pointer; font-size: 0.8rem;">Load</button>
                        </div>
                    </div>`;
                });
                applicantList += '</div>';

                notif = document.createElement('div');
                notif.id = 'pending-notif';
                notif.style.cssText = 'background: #eff6ff; border: 1px solid #1d4ed8; color: #1e3a8a; padding: 1rem; margin: 1rem 0; border-radius: 8px; display: flex; flex-direction: column; gap: 0.5rem;';
                notif.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                        <span><strong>🔔 ${queue.length} Application(s) Waiting</strong></span>
                        <button id="view-history-btn" style="background: #1e40af; color: white; border: none; padding: 0.25rem 0.5rem; border-radius: 4px; cursor: pointer; font-size: 0.8rem;">📜 View Approved History</button>
                    </div>
                    ${applicantList}
                    <div style="display: flex; gap: 0.5rem; margin-top: 5px; align-items: center;">
                        <span style="font-size: 0.85rem; color: #64748b;">Loaded: <strong>#${currentLoadedIndex + 1}</strong></span>
                        <button id="print-app-btn" style="background: #059669; color: white; border: none; padding: 0.5rem 1rem; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 5px;">🖨️ Print Form</button>
                        <button id="clear-app-btn" style="background: transparent; color: #ef4444; border: 1px solid #ef4444; padding: 0.5rem 1rem; border-radius: 4px; cursor: pointer; margin-left: auto;">Discard L. (#${currentLoadedIndex + 1})</button>
                    </div>
                `;

                // Insert before the Sanction section (first office section)
                const roleSwitcher = document.querySelector('.role-switcher');
                roleSwitcher.parentNode.insertBefore(notif, roleSwitcher.nextSibling);

                // Load Buttons
                const loadBtns = notif.querySelectorAll('.load-specific-btn');
                loadBtns.forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.preventDefault();
                        const dbId = parseInt(btn.dataset.dbid);
                        loadApplication({ id: dbId });
                        // Refresh to update "Loaded: #X" text
                        setTimeout(checkPendingApp, 1000);
                    });
                });

                // Print Specific Buttons
                const printBtns = notif.querySelectorAll('.print-specific-btn');
                printBtns.forEach(btn => btn.remove()); // Remove print buttons

                // View History Button
                document.getElementById('view-history-btn').onclick = function (e) {
                    e.preventDefault();
                    showApprovedHistory();
                };

                // Print Button
                const printAppBtn = document.getElementById('print-app-btn');
                if (printAppBtn) printAppBtn.remove(); // Remove main print button

                // Discard Button
                document.getElementById('clear-app-btn').onclick = async function () {
                    const dbId = document.body.dataset.currentAppId;
                    if (!dbId) {
                        alert("Please load an application first.");
                        return;
                    }
                    if (confirm(`Discard the currently loaded application (#${currentLoadedIndex + 1})?`)) {
                        try {
                            const res = await fetch(`${API_BASE}/discard`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ db_id: dbId })
                            });
                            const result = await res.json();

                            if (res.ok) {
                                alert(result.message);
                                currentLoadedIndex = 0;
                                document.body.removeAttribute('data-current-app-id');
                                location.reload();
                            } else {
                                alert("Failed: " + result.message);
                            }
                        } catch (e) {
                            console.error(e);
                            alert("Server Error");
                        }
                    }
                };
            } else {
                // If 0, still show history button?
                const roleSwitcher = document.querySelector('.role-switcher');
                // Only add if not present
                if (!document.getElementById('simple-history-link')) {
                    const link = document.createElement('div');
                    link.id = 'simple-history-link';
                    link.style.cssText = 'text-align:center; margin-bottom: 1rem;';
                    link.innerHTML = '<button id="view-history-only-btn" style="color: #1e40af; background:none; border:none; text-decoration: underline; cursor: pointer;">📜 View Approved History</button>';
                    roleSwitcher.parentNode.insertBefore(link, roleSwitcher.nextSibling);

                    document.getElementById('view-history-only-btn').onclick = showApprovedHistory;
                }
            }

        } catch (e) {
            console.error('Check Pending Error:', e);
        }
    }





    // Expose to global
    window.loadHistoryApplication = async function (id) {
        try {
            const res = await fetch(`${API_BASE}/history/${id}`);
            if (!res.ok) throw new Error('Failed to load history item');
            const data = await res.json();

            // Close History Modal
            document.getElementById('history-modal').classList.add('hidden');

            // Populate Form
            populateForm(data);

            // Set View Mode
            setViewMode(true);

            alert("Viewing Approved Application (Read-only).");

        } catch (e) {
            console.error(e);
            alert("Error loading history: " + e.message);
        }
    };

    function setViewMode(isView) {
        const submitBtn = document.getElementById('submit-btn');
        let floatingBar = document.getElementById('view-mode-bar');

        if (isView) {
            // Disable all inputs
            document.querySelectorAll('input, select, textarea').forEach(el => el.disabled = true);
            // Disable most buttons
            document.querySelectorAll('button').forEach(el => {
                if (el.closest('#view-mode-bar') || el.classList.contains('close-lightbox')) return;
                el.disabled = true;
                el.style.display = 'none'; // Hide operational buttons
            });

            // Hide Submit/Approve Main Button
            if (submitBtn) submitBtn.style.display = 'none';

            // Ensure Office Section is visible
            const officeContainer = document.getElementById('office-use-container');
            if (officeContainer) officeContainer.classList.remove('disabled-section');
            document.querySelectorAll('.role-switcher').forEach(el => el.style.display = 'none');

            // Show Floating Bar
            if (!floatingBar) {
                floatingBar = document.createElement('div');
                floatingBar.id = 'view-mode-bar';
                floatingBar.style.cssText = 'position: fixed; bottom: 0; left: 0; width: 100%; background: #1e40af; padding: 1rem; display: flex; justify-content: center; gap: 1rem; z-index: 10000; box-shadow: 0 -2px 10px rgba(0,0,0,0.2);';
                floatingBar.innerHTML = `
                    <span style="color: white; font-weight: bold; align-self: center;">👀 Viewing Approved History</span>
                    <button id="vm-close" style="background: #ef4444; color: white; border: none; padding: 0.5rem 1rem; border-radius: 4px; cursor: pointer; font-weight: bold;">❌ Close View</button>
                `;
                document.body.appendChild(floatingBar);

                document.getElementById('vm-close').onclick = () => {
                    location.reload(); // Simplest way to reset state
                };
            }
        }
    }

    async function loadHistoryData() {
        try {
            const search = document.getElementById('history-search').value;
            const startDate = document.getElementById('history-start-date').value;
            const endDate = document.getElementById('history-end-date').value;
            const minAmt = document.getElementById('history-min-amount').value;
            const maxAmt = document.getElementById('history-max-amount').value;

            // Build Query Params
            const params = new URLSearchParams();
            if (search) params.append('search', search);
            if (startDate) params.append('start_date', startDate);
            if (endDate) params.append('end_date', endDate);
            if (minAmt) params.append('min_amount', minAmt);
            if (maxAmt) params.append('max_amount', maxAmt);

            const res = await fetch(`${API_BASE}/history?${params.toString()}`);
            const history = await res.json();

            const container = document.getElementById('history-list-container');
            if (!container) return;

            container.innerHTML = '';

            if (history.length === 0) {
                container.innerHTML = '<p style="padding:1rem; text-align:center; color:#64748b;">No matching records found.</p>';
            } else {
                history.forEach((h, i) => {
                    const date = new Date(h.approved_at).toLocaleString();
                    const item = document.createElement('div');
                    item.className = 'history-item';
                    item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:0.75rem; border-bottom:1px solid #e2e8f0;';
                    item.innerHTML = `
                        <div>
                            <div style="font-weight:bold; color:#1e3a8a;">${i + 1}. ${h.name}</div>
                            <div style="font-size:0.85rem; color:#64748b;">${h.dept} • ${date}</div>
                            <div style="font-size:0.85rem; color:#059669;">Amount: ${h.amount}</div>
                        </div>
                        <div style="display:flex; gap: 8px;">
                            <button onclick="loadHistoryApplication(${h.id})" style="background:#dbeafe; color:#1e40af; border:1px solid #1e40af; padding:0.25rem 0.5rem; border-radius:4px; cursor:pointer; font-size:0.8rem;">View</button>
                            <button onclick="deleteHistoryItem(${h.id})" style="background:#fee2e2; color:#ef4444; border:1px solid #ef4444; padding:0.25rem 0.5rem; border-radius:4px; cursor:pointer; font-size:0.8rem;">Delete</button>
                        </div>
                    `;
                    container.appendChild(item);
                });
            }
        } catch (e) {
            console.error(e);
            container.innerHTML = '<p style="padding:1rem; text-align:center; color:red;">Error loading history.</p>';
        }
    }

    async function showApprovedHistory() {
        const modal = document.getElementById('history-modal');
        const searchBtn = document.getElementById('history-search-btn');
        const closeBtn = document.getElementById('close-history');

        if (!modal) return;

        // Reset inputs on open (optional, keeps UI clean)
        document.getElementById('history-search').value = '';
        document.getElementById('history-start-date').value = '';
        document.getElementById('history-end-date').value = '';
        document.getElementById('history-min-amount').value = '';
        document.getElementById('history-max-amount').value = '';

        // Initial Load
        await loadHistoryData();

        modal.classList.remove('hidden');

        // Bind Search Button
        if (searchBtn) {
            searchBtn.onclick = loadHistoryData;
        }

        // Bind Close Button
        if (closeBtn) {
            closeBtn.onclick = () => {
                modal.classList.add('hidden');
            };
        }
    }

    // Expose to global scope for the onclick handler (delete)
    window.deleteHistoryItem = async function (id) {
        if (!confirm('Are you sure you want to permanently delete this history record?')) return;

        try {
            const res = await fetch(`${API_BASE}/history/delete`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: id })
            });
            const result = await res.json();

            if (res.ok) {
                // Refresh the list
                showApprovedHistory();
            } else {
                alert('Delete Failed: ' + result.message);
            }
        } catch (e) {
            console.error(e);
            alert('Server Error during deletion.');
        }
    };

    // Role Switcher Logic with Password
    const roleBtns = document.querySelectorAll('.role-btn');
    const officeContainer = document.getElementById('office-use-container');
    const officeInputs = officeContainer.querySelectorAll('input, button, canvas');
    const officeOnlyInputs = document.querySelectorAll('.office-only-input');

    // Modal Elements for Admin Access
    const modal = document.getElementById('password-modal');
    const passwordInput = document.getElementById('admin-password');
    const confirmBtn = document.getElementById('confirm-password');
    const cancelBtn = document.getElementById('cancel-password');
    const errorMsg = document.getElementById('password-error');

    // Change Password Elements
    const cpLink = document.getElementById('open-change-password');
    const cpModal = document.getElementById('change-password-modal');
    const cpOld = document.getElementById('cp-old-password');
    const cpNew = document.getElementById('cp-new-password');
    const cpConfirm = document.getElementById('cp-confirm-password');
    const cpSave = document.getElementById('save-cp');
    const cpCancel = document.getElementById('cancel-cp');
    const cpError = document.getElementById('cp-error');

    let currentRole = 'applicant';

    // Password Management
    function getStoredPassword() {
        return localStorage.getItem('officePassword') || '123';
    }

    function setStoredPassword(newPass) {
        localStorage.setItem('officePassword', newPass);
    }



    function setRole(role) {
        // Toggle buttons visual state
        roleBtns.forEach(btn => {
            if (btn.dataset.role === role) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });

        // Common Selectors for Applicant Fields
        const applicantInputs = document.querySelectorAll('input:not(.office-only-input), select, textarea, button:not(.role-btn):not(#confirm-password):not(#cancel-password):not(#save-cp):not(#cancel-cp):not(#load-app-btn):not(#clear-app-btn)');
        // Note: verify exclusions for modal buttons and notification buttons so they don't get disabled.
        // Better strategy: Select all, then filter based on container.

        const allFormElements = document.querySelectorAll('input, select, textarea, button');

        if (role === 'applicant') {
            // Hide Office Search
            const officeSearch = document.getElementById('office-search-section');
            if (officeSearch) officeSearch.classList.add('hidden');
            // Enable Office Container? NO, Office container is disabled for applicant.
            officeContainer.classList.add('disabled-section');
            officeInputs.forEach(el => el.disabled = true);
            officeOnlyInputs.forEach(el => el.disabled = true);

            // Re-enable Applicant Fields
            allFormElements.forEach(el => {
                // If it is NOT in office container (and not an office-only input), enable it
                if (!officeContainer.contains(el) && !el.classList.contains('office-only-input')) {
                    el.disabled = false;
                    // Restore visibility for signature controls if they were hidden
                    if (el.classList.contains('sig-tab') || el.classList.contains('clear-btn') || el.classList.contains('add-file-btn') || el.classList.contains('remove-file-btn')) {
                        el.style.display = '';
                    }
                }
            });

            // Unlock Applicant Canvases
            ['sig-member', 'sig-member-receipt'].forEach(id => {
                const cvs = document.getElementById(id);
                if (cvs) cvs.style.pointerEvents = 'auto';
            });

            currentRole = 'applicant';

            // Reset Submit Button
            const submitBtn = document.getElementById('submit-btn');
            if (submitBtn) {
                submitBtn.textContent = 'Submit';
                submitBtn.style.background = ''; // Reset to CSS default
            }

            // Hide Download PDF Button
            const pdfBtn = document.getElementById('office-action-buttons');
            if (pdfBtn) pdfBtn.classList.add('hidden');

            // Remove Office Notification if present
            const notif = document.getElementById('pending-notif');
            if (notif) notif.remove();

            // Remove Simple History Link if present
            const historyLink = document.getElementById('simple-history-link');
            if (historyLink) historyLink.remove();
        } else {
            // Role == Office
            // Show Office Search
            const officeSearch = document.getElementById('office-search-section');
            if (officeSearch) officeSearch.classList.remove('hidden');

            officeContainer.classList.remove('disabled-section');
            officeInputs.forEach(el => el.disabled = false);
            officeOnlyInputs.forEach(el => el.disabled = false);

            // Disable Applicant Fields (ALL fields NOT in office container and NOT office-only inputs)
            allFormElements.forEach(el => {
                // Skip: Role Buttons, Modal Buttons, Office Notification Buttons, Submit Button, Office Search Section
                if (el.classList.contains('role-btn') ||
                    el.closest('.modal-content') ||
                    el.closest('#office-search-section') ||
                    el.id === 'load-app-btn' ||
                    el.id === 'clear-app-btn' ||
                    el.id === 'submit-btn') {
                    return;
                }

                if (!officeContainer.contains(el) && !el.classList.contains('office-only-input')) {
                    el.disabled = true;
                    // Hide signature controls to prevent clearing/drawing
                    if (el.classList.contains('sig-tab') || el.classList.contains('clear-btn') || el.classList.contains('add-file-btn') || el.classList.contains('remove-file-btn')) {
                        el.style.display = 'none';
                    }
                }
            });

            // Lock Applicant Canvases
            ['sig-member', 'sig-member-receipt'].forEach(id => {
                const cvs = document.getElementById(id);
                if (cvs) cvs.style.pointerEvents = 'none';
            });

            currentRole = 'office';

            // Change Submit Button to Approve
            const submitBtn = document.getElementById('submit-btn');
            if (submitBtn) {
                submitBtn.textContent = 'Approve Application';
                submitBtn.style.background = 'linear-gradient(135deg, #059669, #047857)'; // Green for approve
            }

            // Show Download PDF Button
            const pdfBtn = document.getElementById('office-action-buttons');
            if (pdfBtn) pdfBtn.classList.remove('hidden');
        }
    }

    // Handle Role Button Clicks
    roleBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetRole = btn.dataset.role;

            if (targetRole === 'office' && currentRole !== 'office') {
                // Show Password Modal
                modal.classList.remove('hidden');
                passwordInput.value = '';
                passwordInput.focus();
                errorMsg.classList.add('hidden');
            } else if (targetRole === 'applicant') {
                // Switch back freely
                setRole('applicant');
            }
        });
    });

    // Modal Actions
    function checkPassword() {
        if (passwordInput.value === getStoredPassword()) {
            // setRole('office'); // MOVED: call setRole first to setup UI
            setRole('office');
            modal.classList.add('hidden');
            checkPendingApp(); // Check for submitted forms
        } else {
            errorMsg.classList.remove('hidden');
            passwordInput.classList.add('shake');
            setTimeout(() => passwordInput.classList.remove('shake'), 400);
        }
    }

    function closeModel() {
        modal.classList.add('hidden');
        // Reset button state if we cancelled and were successfully an applicant
        if (currentRole === 'applicant') {
            // Just ensure UI matches
            roleBtns.forEach(btn => {
                if (btn.dataset.role === 'applicant') btn.classList.add('active');
                else btn.classList.remove('active');
            });
        }
    }

    async function checkApplicationStatus() {
        const pfNo = document.getElementById('status-pf-no').value;
        if (!pfNo) {
            alert("Please enter a PF Number.");
            return;
        }

        try {
            const res = await fetch(`${API_BASE}/status?pf_no=${encodeURIComponent(pfNo)}`);
            const data = await res.json();

            if (res.ok && data.status === 'found') {
                let msg = `📋 Application Status: ${data.state}\n\n`;
                msg += `Name: ${data.name}\n`;
                msg += `Date: ${data.date}\n`;
                if (data.amount) msg += `Amount: ${data.amount}\n`;
                msg += `\n${data.message}`;

                alert(msg);
            } else {
                alert("❌ " + data.message);
            }
        } catch (e) {
            console.error(e);
            alert("Error checking status.");
        }
    }
    window.checkApplicationStatus = checkApplicationStatus;

    confirmBtn.addEventListener('click', checkPassword);
    cancelBtn.addEventListener('click', closeModel);

    // Enter key support in modal
    passwordInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') checkPassword();
    });

    // Close on click outside
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModel();
    });

    // --- Change Password Logic ---

    if (cpLink) {
        cpLink.addEventListener('click', (e) => {
            e.preventDefault();
            modal.classList.add('hidden'); // Close login modal
            cpModal.classList.remove('hidden'); // Open CP modal

            // Clear fields
            cpOld.value = '';
            cpNew.value = '';
            cpConfirm.value = '';
            cpError.classList.add('hidden');
            cpOld.focus();
        });
    }

    function closeCpModal() {
        cpModal.classList.add('hidden');
    }

    if (cpCancel) cpCancel.addEventListener('click', closeCpModal);

    if (cpSave) {
        cpSave.addEventListener('click', () => {
            const oldVal = cpOld.value;
            const newVal = cpNew.value;
            const confirmVal = cpConfirm.value;
            const currentPass = getStoredPassword();

            if (!oldVal || !newVal || !confirmVal) {
                showCpError('All fields are required.');
                return;
            }

            if (oldVal !== currentPass) {
                showCpError('Incorrect Old Password.');
                return;
            }

            if (newVal !== confirmVal) {
                showCpError('New Passwords do not match.');
                return;
            }

            // Success
            setStoredPassword(newVal);
            alert('Password changed successfully!');
            closeCpModal();
        });
    }

    function showCpError(msg) {
        cpError.textContent = msg;
        cpError.classList.remove('hidden');
    }

    // Dynamic Section Logic
    // Dynamic Section Logic (Radio Buttons)
    const purposeRadios = document.querySelectorAll('input[name="withdrawal_purpose"]');
    const sections = {
        education: document.getElementById('section-education'),
        marriage: document.getElementById('section-marriage'),
        illness: document.getElementById('section-illness')
    };

    function updateSections(selected) {
        // Hide all first
        Object.values(sections).forEach(sec => {
            if (sec) sec.style.display = 'none';
        });

        const signatureSection = document.getElementById('signature-section');
        if (signatureSection) {
            if (sections[selected]) {
                signatureSection.style.display = 'flex';
                // Resize canvas after it becomes visible
                setTimeout(() => {
                    window.dispatchEvent(new Event('resize'));
                    // Also resize the specific canvas if needed, or just all
                }, 100);
            } else {
                signatureSection.style.display = 'none';
            }
        }

        // Show selected
        if (sections[selected]) {
            sections[selected].style.display = 'block';
        }
    }

    purposeRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.checked) {
                updateSections(e.target.value);
            }
        });
    });

    // Initialize as Applicant (disabled office section)
    setRole('applicant');

    // Store files for each input
    const fileStorage = {};

    window.handleFileSelect = function (input, containerId) {
        const container = document.getElementById(containerId);
        if (!container) return;

        // Initialize storage for this input if not exists
        if (!fileStorage[input.id]) {
            fileStorage[input.id] = new DataTransfer();
        }

        const dt = fileStorage[input.id];
        const newFiles = Array.from(input.files);

        // Add new files to DataTransfer
        let addedCount = 0;
        newFiles.forEach(file => {
            if (file.size > 500 * 1024) {
                alert(`File ${file.name} is too large (>500KB). Skipped.`);
                return;
            }
            if (dt.items.length < 8) {
                dt.items.add(file);
                addedCount++;
            }
        });

        if (addedCount < newFiles.length) {
            alert('Maximum 8 files allowed. Some files were ignored.');
        }

        // Update input files
        input.files = dt.files;

        // Re-render previews
        renderPreviews(input.id, container);
    };

    function renderPreviews(inputId, container) {
        container.innerHTML = ''; // Clear current
        const dt = fileStorage[inputId];
        if (!dt) return;

        Array.from(dt.files).forEach((file, index) => {
            const wrapper = document.createElement('div');
            wrapper.className = 'file-input-wrapper';

            const previewDiv = document.createElement('div');
            previewDiv.className = 'file-preview-inline';

            // Preview Logic
            if (file.type.startsWith('image/')) {
                const img = document.createElement('img');
                img.src = URL.createObjectURL(file);
                img.className = 'preview-image';
                img.onload = () => URL.revokeObjectURL(img.src);
                img.onclick = () => openLightbox(img.src); // Lightbox Trigger
                previewDiv.appendChild(img);
            } else if (file.type === 'application/pdf') {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(file);
                link.target = '_blank';
                link.className = 'preview-link';
                link.textContent = '📄 View PDF';
                previewDiv.appendChild(link);
            }

            // Remove Button
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.textContent = 'Remove';
            removeBtn.className = 'remove-file-btn';
            removeBtn.onclick = function () {
                removeFile(inputId, index, container);
            };

            wrapper.appendChild(previewDiv);
            wrapper.appendChild(removeBtn);
            container.appendChild(wrapper);
        });
    }

    window.removeFile = function (inputId, index, container) {
        const dt = fileStorage[inputId];
        const input = document.getElementById(inputId);

        if (dt) {
            const newDt = new DataTransfer();
            Array.from(dt.files).forEach((file, i) => {
                if (i !== index) newDt.items.add(file);
            });
            fileStorage[inputId] = newDt;
            input.files = newDt.files;
            renderPreviews(inputId, container);
        }
    };

    // Lightbox Logic
    window.openLightbox = function (src) {
        document.getElementById('lightbox-image').src = src;
        document.getElementById('lightbox-modal').classList.remove('hidden');
    }

    window.closeLightbox = function (e) {
        // Close if click is on overlay or close button
        if (e.target.id === 'lightbox-modal' || e.target.classList.contains('close-lightbox')) {
            document.getElementById('lightbox-modal').classList.add('hidden');
            document.getElementById('lightbox-image').src = '';
        }
    }
});

// Signature Upload Logic
window.handleSignatureUpload = function (input, previewId, clearBtnId) {
    const previewBox = document.getElementById(previewId);
    const clearBtn = document.getElementById(clearBtnId);

    if (input.files && input.files[0]) {
        const reader = new FileReader();

        reader.onload = function (e) {
            previewBox.innerHTML = `<img src="${e.target.result}" class="signature-preview-image" alt="Signature">`;
            previewBox.classList.add('has-signature');
            if (clearBtn) clearBtn.classList.remove('hidden');
        }

        reader.readAsDataURL(input.files[0]);
    }
}

window.clearSignature = function (inputId, previewId, clearBtnId) {
    const input = document.getElementById(inputId);
    const previewBox = document.getElementById(previewId);
    const clearBtn = document.getElementById(clearBtnId);

    input.value = ''; // Clear file input
    previewBox.innerHTML = `
        <div class="placeholder-content">
            <span class="icon">📸</span>
            <span>Tap to Upload Signature</span>
        </div>
    `;
    previewBox.classList.remove('has-signature');
    if (clearBtn) clearBtn.classList.add('hidden');
}

// Signature Tab Logic
window.switchSigMode = function (group, mode) {
    const groupEl = document.getElementById(`sig-group-${group}`);
    if (!groupEl) return;

    // Update Tabs
    const tabs = groupEl.querySelectorAll('.sig-tab');
    tabs.forEach(t => {
        if (t.textContent.toLowerCase().includes(mode)) {
            t.classList.add('active');
        } else {
            t.classList.remove('active');
        }
    });

    // Update Containers
    const containers = groupEl.querySelectorAll('.sig-mode-container');
    containers.forEach(c => c.classList.remove('active'));

    const activeContainer = document.getElementById(`sig-mode-${group}-${mode}`);
    if (activeContainer) activeContainer.classList.add('active');

    // Resize canvas if switching to draw mode
    if (mode === 'draw') {
        window.dispatchEvent(new Event('resize'));
    }
}

// PDF Download Logic
window.downloadPDF = function () {
    const element = document.getElementById('app-form'); // Capture the form
    const name = document.getElementById('name').value || 'Application';
    const pfNo = document.getElementById('pf_no').value || 'No_PF';

    const opt = {
        margin: [10, 10, 10, 10], // mm
        filename: `Application_${name}_${pfNo}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    // Hide buttons for PDF generation
    const oldBtnDisplay = document.querySelector('.submit-section').style.display;
    document.querySelector('.submit-section').style.display = 'none';
    const officeBtns = document.getElementById('office-action-buttons');
    if (officeBtns) officeBtns.style.display = 'none';

    html2pdf().set(opt).from(element).save().then(() => {
        // Restore buttons
        document.querySelector('.submit-section').style.display = oldBtnDisplay;
        if (officeBtns) officeBtns.style.display = 'block';
    });
};




"use strict";

(function() {
    var MINECRAFT_ASIN = "B00992CF6W";
    var MINECRAFT_PAGE = "https://www.amazon.com/dp/" + MINECRAFT_ASIN;
    // Amazon's listing does not expose appVersionNo for every account. This
    // mapping was observed on the live listing and confirmed by a successful
    // download; only use it while the listing still shows this exact release.
    var VERIFIED_RELEASE = {name:"1.26.70.3", appVersionNo:"655"};
    var attemptLog = [];
    var loginAttempt = null;

    function resetAttemptLog() {
        attemptLog = [];
        appendAttemptLog("attempt.started", {
            time: new Date().toISOString(),
            extensionVersion: chrome.runtime.getManifest().version,
            targetAsin: MINECRAFT_ASIN,
            versionStrategy: "live Amazon appVersionNo, or verified code for matching live release"
        });
    }

    function appendAttemptLog(stage, details) {
        attemptLog.push({stage:stage, time:new Date().toISOString(), details:details || {}});
        var box = document.getElementById("current-download-debug-log");
        if (box) box.value = JSON.stringify(attemptLog, null, 2);
    }

    function validVersion(value) {
        value = String(value || "").trim();
        return /^\d{1,12}$/.test(value) ? value : "";
    }

    function resolveMinecraftVersion() {
        appendAttemptLog("version.lookup.started", {url:MINECRAFT_PAGE});
        return fetch(MINECRAFT_PAGE, {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            redirect: "follow"
        }).then(function(response) {
            appendAttemptLog("version.lookup.http", {
                status: response.status,
                ok: response.ok,
                finalUrl: response.url,
                contentType: response.headers.get("content-type") || ""
            });
            if (!response.ok) throw new Error("Amazon returned HTTP " + response.status + " while checking the Minecraft listing.");
            return response.text();
        }).then(function(html) {
            var documentCopy = new DOMParser().parseFromString(html, "text/html");
            var selectors = [
                '#handleBuy input[name="appVersionNo"]',
                'form input[name="appVersionNo"]'
            ];
            var forms = documentCopy.querySelectorAll("form");
            for (var f = 0; f < forms.length; f++) {
                var asinField = forms[f].querySelector('input[name="asin"]');
                var versionField = forms[f].querySelector('input[name="appVersionNo"]');
                if (asinField && String(asinField.value || "").toUpperCase() === MINECRAFT_ASIN && versionField) {
                    var formVersion = validVersion(versionField.value || versionField.getAttribute("value"));
                    if (formVersion) {
                        appendAttemptLog("version.resolved", {version:formVersion, source:"matching Minecraft purchase form"});
                        return formVersion;
                    }
                }
            }
            for (var i = 0; i < selectors.length; i++) {
                var field = documentCopy.querySelector(selectors[i]);
                var value = field && validVersion(field.value || field.getAttribute("value"));
                if (value) {
                    appendAttemptLog("version.resolved", {version:value, source:selectors[i]});
                    return value;
                }
            }

            var patterns = [
                /name=["']appVersionNo["'][^>]{0,500}value=["'](\d{1,12})["']/i,
                /value=["'](\d{1,12})["'][^>]{0,500}name=["']appVersionNo["']/i,
                /["']appVersionNo["']\s*[:=]\s*["'](\d{1,12})["']/i,
                /\\"appVersionNo\\"\s*:\s*\\"(\d{1,12})\\"/i
            ];
            for (var j = 0; j < patterns.length; j++) {
                var match = html.match(patterns[j]);
                var fallback = match && validVersion(match[1]);
                if (fallback) {
                    appendAttemptLog("version.resolved", {version:fallback, source:"embedded listing metadata pattern " + (j + 1)});
                    return fallback;
                }
            }
            var technicalDetails = documentCopy.querySelector("#masTechnicalDetails-btf");
            var versionName = "";
            if (technicalDetails) {
                var labels = technicalDetails.querySelectorAll(".a-text-bold");
                for (var k = 0; k < labels.length; k++) {
                    if (/^Version:\s*$/i.test(labels[k].textContent || "")) {
                        var valueNode = labels[k].nextElementSibling;
                        versionName = valueNode ? String(valueNode.textContent || "").trim() : "";
                        break;
                    }
                }
            }
            var displaySource = "technical details";
            if (!versionName) {
                var latestUpdate = documentCopy.querySelector("#mas-latest-updates strong");
                var updateText = latestUpdate ? String(latestUpdate.textContent || "") : "";
                var updateVersion = updateText.match(/\bversion\s+(\d+(?:\.\d+)+)\b/i);
                versionName = updateVersion ? updateVersion[1] : "";
                displaySource = "latest updates";
            }
            appendAttemptLog("version.lookup.displayed", {versionName:versionName || null, source:displaySource});
            if (versionName === VERIFIED_RELEASE.name) {
                appendAttemptLog("version.resolved", {
                    version:VERIFIED_RELEASE.appVersionNo,
                    displayedVersion:versionName,
                    source:"verified code for matching live release"
                });
                return VERIFIED_RELEASE.appVersionNo;
            }
            throw new Error("Amazon did not expose a numeric Minecraft version, and its displayed release is not a verified match. No older version was used.");
        });
    }

    function showUser(user) {
        document.querySelector("section.section-info").style.display = "block";
        document.getElementById("current-download-debug").style.display = "block";
        document.getElementById("txt-customer-name").textContent = user.name || "Signed in";
        document.getElementById("txt-device-name").textContent = user.device.device_name || "Registered Kindle Fire";
        var debugBox = document.getElementById("current-download-debug-log");
        debugBox.value = "No download attempt has been made on this page.";
        document.getElementById("btn-copy-current-debug").addEventListener("click", function(event) {
            event.preventDefault();
            var copyButton = event.currentTarget;
            var text = debugBox.value;
            var copied = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error("Clipboard API unavailable"));
            copied.catch(function() {
                debugBox.focus();
                debugBox.select();
                document.execCommand("copy");
            }).then(function() {
                copyButton.textContent = "Copied";
                setTimeout(function() { copyButton.textContent = "Copy Debug Log"; }, 1200);
            });
        });
        document.getElementById("btn-download-minecraft").addEventListener("click", function(event) {
            event.preventDefault();
            var button = event.currentTarget;
            var status = document.getElementById("download-status");
            resetAttemptLog();
            button.disabled = true;
            button.textContent = "Finding latest version...";
            status.textContent = "Checking the live Minecraft listing on Amazon...";
            resolveMinecraftVersion().then(function(version) {
                appendAttemptLog("download.request.started", {asin:MINECRAFT_ASIN, appVersionNo:version});
                button.textContent = "Requesting APK...";
                status.textContent = "Requesting Minecraft version " + version + " from Amazon...";
                BrowserMessage.sendMessage({cmd:"download", data:{asin:MINECRAFT_ASIN, appVersionNo:version}}, function(response) {
                    button.disabled = false;
                    button.textContent = "Download APK";
                    if (!response) {
                        appendAttemptLog("download.response.missing", {message:"No response was received from the extension background service."});
                        status.textContent = "No response was received from the extension.";
                        return;
                    }
                    if (response.error) {
                        appendAttemptLog("download.failed", {
                            errorType: response.error.type || "Unknown",
                            message: response.error.message || "Amazon did not authorize the download.",
                            requestedVersion: version
                        });
                        status.textContent = "Download failed: " + (response.error.message || response.error.type || "Amazon did not authorize the download.");
                        return;
                    }
                    appendAttemptLog("download.started", {
                        requestedVersion: version,
                        deliveredVersion: response.version || null,
                        variant: response.variant || null,
                        profileKey: response.profileKey || null
                    });
                    status.textContent = "Minecraft version " + version + " download started.";
                });
            }).catch(function(error) {
                button.disabled = false;
                button.textContent = "Download APK";
                appendAttemptLog("attempt.failed", {
                    errorName: error && error.name ? error.name : "Error",
                    message: error && error.message ? error.message : "The latest Minecraft version could not be determined."
                });
                status.textContent = error && error.message ? error.message : "The latest Minecraft version could not be determined.";
            });
        });
        document.getElementById("btn-logout").addEventListener("click", function(event) {
            event.preventDefault();
            if (!confirm("Log out and clear the synthetic device registration from this extension?")) return;
            BrowserStorage.remove("user", function() {
                BrowserStorage.remove("global_device_serial", function() {
                    BrowserStorage.remove("devices", function() { window.location.reload(); });
                });
            });
        });
    }

    function showLogin() {
        document.querySelector("section.section-login").style.display = "block";
        var button = document.getElementById("btn-oa2");
        var panel = document.getElementById("login-code-panel");
        var status = document.getElementById("login-status");

        function stopLogin(message) {
            if (loginAttempt) {
                loginAttempt.cancelled = true;
                clearTimeout(loginAttempt.timer);
                loginAttempt = null;
            }
            button.disabled = false;
            button.textContent = "Login using Amazon";
            panel.style.display = "none";
            status.textContent = message;
        }

        function schedulePoll(attempt, user, pair, intervalMs) {
            if (attempt.cancelled) return;
            if (Date.now() >= attempt.deadline) {
                stopLogin("The Amazon sign-in code expired. Click Login using Amazon to try again.");
                return;
            }
            attempt.timer = setTimeout(function() {
                if (attempt.cancelled) return;
                BrowserMessage.sendMessage({
                    cmd: "pollDeviceCode",
                    data: {serial: user.device.device_serial, publicCode: pair.public_code, privateCode: pair.private_code}
                }, function(result) {
                    if (attempt.cancelled) return;
                    if (!result) {
                        stopLogin("The extension background service did not respond. Please try again.");
                        return;
                    }
                    if (result.pending) {
                        status.textContent = "Waiting for approval on Amazon...";
                        schedulePoll(attempt, user, pair, intervalMs);
                        return;
                    }
                    if (result.error) {
                        stopLogin("Amazon device registration failed: " + (result.error.message || result.error.type || "Unknown error"));
                        return;
                    }
                    var registeredUser = user;
                    var response = result.response;
                    var success = response && response.success;
                    var tokens = success && success.tokens || {};
                    var extensions = success && success.extensions || {};
                    if (!success || !tokens.bearer || !tokens.bearer.access_token ||
                        !tokens.mac_dms || !tokens.mac_dms.adp_token || !tokens.mac_dms.device_private_key) {
                        stopLogin("Amazon approved the code but did not return usable device credentials.");
                        return;
                    }
                    registeredUser.access_token = tokens.bearer.access_token;
                    registeredUser.name = extensions.customer_info && extensions.customer_info.name || "Signed in";
                    registeredUser.device.device_name = extensions.device_info && extensions.device_info.device_name || "Registered Kindle Fire";
                    registeredUser.device.main_adp_token = tokens.mac_dms.adp_token;
                    registeredUser.device.main_device_private_key = tokens.mac_dms.device_private_key;
                    registeredUser.device.associated_adp_token = tokens.mac_dms.adp_token;
                    registeredUser.device.associated_device_private_key = tokens.mac_dms.device_private_key;
                    registeredUser.device.appstore_credential_source = "device_code_mac_dms_direct";
                    registeredUser.device.delivery_credential_mode = "main";
                    status.textContent = "Amazon approved the code. Saving your session...";
                    BrowserStorage.set({user: registeredUser}, function() {
                        if (attempt.cancelled) return;
                        if (chrome.runtime.lastError) {
                            stopLogin("Could not save the Amazon session: " + chrome.runtime.lastError.message);
                            return;
                        }
                        loginAttempt = null;
                        window.location.reload();
                    });
                });
            }, intervalMs);
        }

        document.getElementById("btn-oa2").addEventListener("click", function(event) {
            event.preventDefault();
            if (loginAttempt) return;
            var attempt = {cancelled: false, timer: null, deadline: 0};
            loginAttempt = attempt;
            button.disabled = true;
            button.textContent = "Preparing sign-in...";
            status.textContent = "Requesting a sign-in code from Amazon...";
            AppstoreUtils.getDeviceSerial(function(serial) {
                AppstoreUtils.getAuthIdentity(function(identity) {
                    AppstoreAPI.createCodePair(serial, identity.deviceType || AppstoreUtils.DEVICE_TYPE_MAIN)
                        .then(function(pair) {
                            if (attempt.cancelled) return;
                            var seconds = Math.max(1, Math.min(Number(pair.expires_in) || 600, 600));
                            var intervalMs = Math.max(5000, Math.min((Number(pair.polling_interval_in_seconds) || 5) * 1000, 30000));
                            attempt.deadline = Date.now() + seconds * 1000;
                            panel.style.display = "block";
                            document.getElementById("login-code").textContent = pair.public_code;
                            button.textContent = "Waiting for approval...";
                            status.textContent = "Enter the code on Amazon. This page will finish sign-in automatically.";
                            BrowserTabs.create({url: "https://www.amazon.com/code"});
                            schedulePoll(attempt, {
                                access_token: "",
                                device: {device_serial: serial, device_model: AppstoreUtils.DEVICE_MODEL, os_version: AppstoreUtils.OS_VERSION}
                            }, pair, intervalMs);
                        }).catch(function(error) {
                            if (!attempt.cancelled) stopLogin(error && error.message || "Could not request an Amazon sign-in code.");
                        });
                });
            });
        });
        document.getElementById("btn-cancel-login").addEventListener("click", function(event) {
            event.preventDefault();
            stopLogin("Sign-in cancelled.");
        });
    }

    BrowserStorage.get("user", function(saved) {
        var user = saved && saved.user ? saved.user : {};
        if (AppstoreUtils.isValidUser(user)) showUser(user);
        else BrowserStorage.remove("user", showLogin);
    });
})();

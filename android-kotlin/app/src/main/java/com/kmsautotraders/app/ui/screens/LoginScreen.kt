package com.kmsautotraders.app.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.kmsautotraders.app.data.ApiClient
import com.kmsautotraders.app.data.UserSession
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LoginScreen(
    expectedRole: String,
    onBack: () -> Unit,
    onAuthenticated: (UserSession) -> Unit
) {
    val scope = rememberCoroutineScope()
    var ownerConfigured by remember { mutableStateOf(true) }
    var checkingStatus by remember { mutableStateOf(expectedRole == "OWNER") }
    var username by remember { mutableStateOf("") }
    var fullName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(expectedRole) {
        if (expectedRole == "OWNER") {
            checkingStatus = true
            try {
                ownerConfigured = ApiClient.isOwnerConfigured()
            } catch (e: Exception) {
                error = e.message
            } finally {
                checkingStatus = false
            }
        }
    }

    val isFirstOwnerClaim = expectedRole == "OWNER" && !ownerConfigured

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        if (isFirstOwnerClaim) "Owner First-Time Setup"
                        else if (expectedRole == "OWNER") "Owner Login"
                        else "Mechanic Login",
                        fontWeight = FontWeight.Bold
                    )
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            if (checkingStatus) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }

            Text(
                text = if (isFirstOwnerClaim)
                    "Create your secure Owner account to lock the KMS Auto Traders system."
                else if (expectedRole == "OWNER")
                    "Sign in with your Owner credentials to manage stock, prices, purchases, and sales."
                else
                    "Sign in with your Mechanic username and password issued by the Owner.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            OutlinedTextField(
                value = username,
                onValueChange = { username = it },
                label = { Text("Username") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )

            if (isFirstOwnerClaim) {
                OutlinedTextField(
                    value = fullName,
                    onValueChange = { fullName = it },
                    label = { Text("Owner Full Name") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text("Mobile Number") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
            }

            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Password") },
                modifier = Modifier.fillMaxWidth(),
                visualTransformation = PasswordVisualTransformation(),
                singleLine = true
            )

            if (error != null) {
                Text(error!!, color = MaterialTheme.colorScheme.error)
            }

            Button(
                onClick = {
                    scope.launch {
                        loading = true
                        error = null
                        try {
                            val session = if (isFirstOwnerClaim) {
                                ApiClient.claimOwner(username, fullName.ifBlank { "Owner" }, phone, password)
                            } else {
                                ApiClient.login(username, password, expectedRole)
                            }
                            onAuthenticated(session)
                        } catch (e: Exception) {
                            error = e.message ?: "Authentication failed"
                        } finally {
                            loading = false
                        }
                    }
                },
                enabled = !loading && username.isNotBlank() && password.length >= 4,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
            ) {
                Text(
                    if (loading) "Verifying..."
                    else if (isFirstOwnerClaim) "Create Owner Account"
                    else "Sign In"
                )
            }
        }
    }
}

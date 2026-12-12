package com.kmsautotraders.app.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.kmsautotraders.app.data.ApiClient
import com.kmsautotraders.app.data.MechanicProduct
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MechanicCatalogScreen(
    mechanicName: String,
    onLogout: () -> Unit
) {
    var query by remember { mutableStateOf("") }
    var products by remember { mutableStateOf<List<MechanicProduct>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshNonce by remember { mutableIntStateOf(0) }

    LaunchedEffect(query, refreshNonce) {
        loading = true
        error = null
        try {
            products = ApiClient.getMechanicProducts(
                query = query,
                bypassCache = refreshNonce > 0
            )
        } catch (e: Exception) {
            error = e.message ?: "Failed to load mechanic catalog"
        } finally {
            loading = false
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Mechanic Rate Portal", fontWeight = FontWeight.Bold)
                        Text(mechanicName, style = MaterialTheme.typography.bodySmall)
                    }
                },
                actions = {
                    IconButton(onClick = { refreshNonce += 1 }, enabled = !loading) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh Catalog")
                    }
                    IconButton(onClick = onLogout) {
                        Icon(Icons.AutoMirrored.Filled.ExitToApp, contentDescription = "Logout")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp)
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Search by name, SKU, or category") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true
            )

            Spacer(modifier = Modifier.height(12.dp))

            when {
                loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
                error != null -> {
                    val errMsg = error!!
                    val isAuthError = errMsg.contains("session", ignoreCase = true) ||
                        errMsg.contains("expired", ignoreCase = true) ||
                        errMsg.contains("unauthorized", ignoreCase = true) ||
                        errMsg.contains("owner token", ignoreCase = true) ||
                        errMsg.contains("sign in", ignoreCase = true)
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(errMsg, color = MaterialTheme.colorScheme.error)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { refreshNonce += 1 }) {
                                Icon(Icons.Default.Refresh, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text("Retry Connection")
                            }
                            if (isAuthError) {
                                Button(onClick = onLogout) {
                                    Text("Sign In Again")
                                }
                            }
                        }
                    }
                }
                products.isEmpty() -> Text("No matching spare parts found.")
                else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    itemsIndexed(products, key = { index, item -> "${item.productId.ifBlank { item.sku }}_$index" }) { _, item ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(16.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                ProductThumbImage(
                                    imageUrl = item.imageUrl,
                                    contentDescription = item.productName,
                                    size = 56.dp,
                                    cornerRadius = 12.dp
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(item.productName, fontWeight = FontWeight.Bold)
                                    Text(
                                        "${item.sku} · ${item.category}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        "${item.availabilityStatus} · Stock: ${item.currentStock}",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (item.currentStock > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                                    )
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        if (item.mechanicPriceMissing && item.mechanicPrice <= 0.0) {
                                            "Rate N/A"
                                        } else {
                                            "₹${String.format(Locale.US, "%.2f", item.mechanicPrice)}"
                                        },
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                    Text(
                                        "Mechanic Rate",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    if (item.retailPrice > 0.0) {
                                        Text(
                                            "Retail ₹${String.format(Locale.US, "%.2f", item.retailPrice)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (item.mrp > 0.0) {
                                        Text(
                                            "MRP ₹${String.format(Locale.US, "%.2f", item.mrp)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

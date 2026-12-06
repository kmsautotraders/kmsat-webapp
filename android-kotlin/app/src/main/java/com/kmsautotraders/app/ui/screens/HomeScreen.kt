package com.kmsautotraders.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.Store
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun HomeScreen(
    isDark: Boolean,
    onToggleTheme: () -> Unit,
    onCustomerClick: () -> Unit,
    onMechanicLoginClick: () -> Unit,
    onOwnerLoginClick: () -> Unit
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End
            ) {
                IconButton(onClick = onToggleTheme) {
                    Icon(
                        imageVector = if (isDark)
                            Icons.Default.LightMode
                        else Icons.Default.DarkMode,
                        contentDescription = "Toggle Theme"
                    )
                }
            }

            Spacer(modifier = Modifier.height(45.dp))

            Text(
                text = "KMS AUTO TRADERS",
                fontSize = 28.sp,
                fontWeight = FontWeight.ExtraBold,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(10.dp))

            Text(
                text = "TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(45.dp))

            RoleButton(
                title = "CUSTOMER",
                subtitle = "Browse spare parts, retail prices & availability",
                icon = Icons.Default.ShoppingBag,
                isPrimary = true,
                onClick = onCustomerClick
            )

            Spacer(modifier = Modifier.height(18.dp))

            RoleButton(
                title = "MECHANIC LOGIN",
                subtitle = "Sign in for special mechanic trade rates",
                icon = Icons.Default.Build,
                isPrimary = false,
                onClick = onMechanicLoginClick
            )

            Spacer(modifier = Modifier.height(18.dp))

            RoleButton(
                title = "OWNER LOGIN",
                subtitle = "Manage stock, purchase & mechanic prices",
                icon = Icons.Default.Store,
                isPrimary = false,
                onClick = onOwnerLoginClick
            )

            Spacer(modifier = Modifier.weight(1f))

            Text(
                text = "Retail & Wholesale Two-Wheeler Spare Parts",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )
        }
    }
}

@Composable
private fun RoleButton(
    title: String,
    subtitle: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    isPrimary: Boolean,
    onClick: () -> Unit
) {
    val container = if (isPrimary)
        MaterialTheme.colorScheme.primary
    else MaterialTheme.colorScheme.surface

    val content = if (isPrimary)
        MaterialTheme.colorScheme.onPrimary
    else MaterialTheme.colorScheme.onSurface

    ElevatedButton(
        onClick = onClick,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 76.dp),
        shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.elevatedButtonColors(
            containerColor = container,
            contentColor = content
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null,
                modifier = Modifier.size(28.dp))
            Spacer(modifier = Modifier.width(16.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold,
                    fontSize = 16.sp)
                Text(subtitle, fontSize = 12.sp)
            }
        }
    }
}
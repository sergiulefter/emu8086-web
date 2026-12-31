data segment
a db 1
ends
code segment
mov ax, data
s: mov al, a
ret
ends
end
